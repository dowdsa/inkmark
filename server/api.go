package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

const maxFeedbackBodyBytes = 32 << 10

var validKinds = map[string]bool{
	"bug":        true,
	"suggestion": true,
	"other":      true,
}

var validStatuses = map[string]bool{
	"new":      true,
	"triaged":  true,
	"resolved": true,
	"closed":   true,
}

type FeedbackRequest struct {
	Kind       string `json:"kind"`
	Title      string `json:"title"`
	Content    string `json:"content"`
	Contact    string `json:"contact"`
	AppVersion string `json:"appVersion"`
	Platform   string `json:"platform"`
	PageURL    string `json:"pageUrl"`
	Website    string `json:"website"`
}

type API struct {
	store          FeedbackStore
	analytics      AnalyticsStore
	limiter        RateLimiter
	loginLimiter   RateLimiter
	users          AdminUserStore
	sessions       AdminSessionStore
	allowedOrigins map[string]bool
	trustProxy     bool
	health         func(ctx context.Context) error
}

func (a *API) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", a.handleHealth)
	mux.HandleFunc("GET /admin", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/admin/", http.StatusMovedPermanently)
	})
	mux.HandleFunc("GET /admin/", handleAdminPage)
	mux.HandleFunc("POST /api/feedback", a.handleCreateFeedback)
	mux.HandleFunc("POST /api/track/pageview", a.handleTrackPageview)
	mux.HandleFunc("POST /api/track/download", a.handleTrackDownload)
	mux.HandleFunc("POST /api/admin/login", a.handleAdminLogin)
	mux.HandleFunc("POST /api/admin/logout", a.handleAdminLogout)
	mux.HandleFunc("GET /api/admin/stats", a.handleAdminStats)
	mux.HandleFunc("GET /api/admin/feedbacks", a.handleAdminList)
	mux.HandleFunc("PATCH /api/admin/feedbacks/{id}", a.handleAdminUpdateStatus)
	return a.withMiddleware(mux)
}

func (a *API) withMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		origin := r.Header.Get("Origin")
		allowedOrigin := origin != "" && (a.allowedOrigins[origin] || sameOrigin(r, origin))
		if allowedOrigin {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Add("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Methods", "POST, GET, PATCH, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
			w.Header().Set("Access-Control-Max-Age", "600")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if origin != "" && !allowedOrigin && (r.Method == http.MethodPost || r.Method == http.MethodPatch) {
			writeError(w, http.StatusForbidden, "来源不被允许")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (a *API) handleHealth(w http.ResponseWriter, r *http.Request) {
	if a.health != nil {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := a.health(ctx); err != nil {
			log.Printf("health check failed: %v", err)
			writeError(w, http.StatusServiceUnavailable, "服务暂不可用")
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *API) handleCreateFeedback(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxFeedbackBodyBytes)
	var req FeedbackRequest
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式不正确")
		return
	}
	// 蜜罐字段：正常用户填不到，机器人提交直接假装成功但不入库也不消耗限流额度
	if strings.TrimSpace(req.Website) != "" {
		writeJSON(w, http.StatusCreated, map[string]any{"ok": true})
		return
	}
	input, err := validateFeedback(req)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	allowed, retryAfter, err := a.limiter.Allow(r.Context(), clientIP(r, a.trustProxy))
	if err != nil {
		// Redis 暂时不可用时放行，宁可少一层防刷也别丢真实反馈
		log.Printf("rate limiter unavailable: %v", err)
	} else if !allowed {
		seconds := int(retryAfter.Seconds())
		if seconds < 1 {
			seconds = 1
		}
		w.Header().Set("Retry-After", strconv.Itoa(seconds))
		writeError(w, http.StatusTooManyRequests, fmt.Sprintf("提交过于频繁，请 %d 分钟后再试", (seconds+59)/60))
		return
	}

	id, err := a.store.Create(r.Context(), input)
	if err != nil {
		log.Printf("create feedback failed: %v", err)
		writeError(w, http.StatusInternalServerError, "提交失败，请稍后再试")
		return
	}
	log.Printf("feedback created id=%d kind=%s", id, input.Kind)
	writeJSON(w, http.StatusCreated, map[string]any{"ok": true, "id": id})
}

func sameOrigin(r *http.Request, origin string) bool {
	parsed, err := url.Parse(origin)
	if err != nil || parsed.Host == "" {
		return false
	}
	return strings.EqualFold(parsed.Host, r.Host)
}

func bearerToken(r *http.Request) string {
	header := r.Header.Get("Authorization")
	const prefix = "Bearer "
	if !strings.HasPrefix(header, prefix) {
		return ""
	}
	return strings.TrimSpace(strings.TrimPrefix(header, prefix))
}

func (a *API) handleTrackPageview(w http.ResponseWriter, r *http.Request) {
	if a.analytics == nil {
		writeError(w, http.StatusServiceUnavailable, "统计服务暂不可用")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 2<<10)
	var req struct {
		Path string `json:"path"`
	}
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式不正确")
		return
	}
	path, ok := normalizeViewPath(req.Path)
	if !ok {
		writeError(w, http.StatusBadRequest, "页面路径不正确")
		return
	}
	day := time.Now().UTC().Format("2006-01-02")
	if err := a.analytics.AddPageView(r.Context(), day, path); err != nil {
		log.Printf("add pageview failed: %v", err)
		writeError(w, http.StatusInternalServerError, "统计写入失败")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *API) handleTrackDownload(w http.ResponseWriter, r *http.Request) {
	if a.analytics == nil {
		writeError(w, http.StatusServiceUnavailable, "统计服务暂不可用")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 2<<10)
	var req struct {
		Platform string `json:"platform"`
		Variant  string `json:"variant"`
	}
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式不正确")
		return
	}
	platform := strings.TrimSpace(strings.ToLower(req.Platform))
	variant := strings.TrimSpace(req.Variant)
	if !validPlatforms[platform] || !validVariant(variant) {
		writeError(w, http.StatusBadRequest, "下载信息不正确")
		return
	}
	day := time.Now().UTC().Format("2006-01-02")
	if err := a.analytics.AddDownload(r.Context(), day, platform, variant); err != nil {
		log.Printf("add download failed: %v", err)
		writeError(w, http.StatusInternalServerError, "统计写入失败")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *API) handleAdminStats(w http.ResponseWriter, r *http.Request) {
	if !a.adminAuthorized(w, r) {
		return
	}
	if a.analytics == nil {
		writeError(w, http.StatusServiceUnavailable, "统计服务暂不可用")
		return
	}
	days := 7
	if raw := r.URL.Query().Get("days"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 30 {
			writeError(w, http.StatusBadRequest, "days 需在 1–30 之间")
			return
		}
		days = n
	}
	today := time.Now().UTC()
	stats, err := a.analytics.GetAnalyticsStats(r.Context(), today, days)
	if err != nil {
		log.Printf("get analytics stats failed: %v", err)
		writeError(w, http.StatusInternalServerError, "读取统计失败，请稍后再试")
		return
	}
	stats.Pageviews.Days = fillDayStats(stats.Pageviews.Days, today, days)
	stats.Downloads.Days = fillDayStats(stats.Downloads.Days, today, days)
	if stats.Downloads.Platforms == nil {
		stats.Downloads.Platforms = make([]PlatformStat, 0)
	}
	seriesByPlatform := make(map[string][]DayStat)
	for _, item := range stats.Downloads.Series {
		seriesByPlatform[item.Platform] = fillDayStats(item.Days, today, days)
	}
	for _, platform := range stats.Downloads.Platforms {
		if _, ok := seriesByPlatform[platform.Platform]; !ok {
			seriesByPlatform[platform.Platform] = fillDayStats(nil, today, days)
		}
	}
	stats.Downloads.Series = make([]PlatformSeries, 0, len(seriesByPlatform))
	for platform, seriesDays := range seriesByPlatform {
		stats.Downloads.Series = append(stats.Downloads.Series, PlatformSeries{Platform: platform, Days: seriesDays})
	}
	sort.SliceStable(stats.Downloads.Series, func(i, j int) bool {
		ri, rj := platformRank(stats.Downloads.Series[i].Platform), platformRank(stats.Downloads.Series[j].Platform)
		if ri != rj {
			return ri < rj
		}
		return stats.Downloads.Series[i].Platform < stats.Downloads.Series[j].Platform
	})
	writeJSON(w, http.StatusOK, stats)
}

func platformRank(platform string) int {
	switch platform {
	case "windows":
		return 0
	case "macos":
		return 1
	case "linux":
		return 2
	default:
		return 9
	}
}

func normalizeViewPath(raw string) (string, bool) {
	switch strings.TrimSpace(raw) {
	case "/", "/index.html":
		return "/", true
	case "/changelog.html":
		return "/changelog.html", true
	case "/feedback.html":
		return "/feedback.html", true
	default:
		return "", false
	}
}

var validPlatforms = map[string]bool{
	"windows": true,
	"macos":   true,
	"linux":   true,
}

func validVariant(variant string) bool {
	if len(variant) == 0 || len(variant) > 64 {
		return false
	}
	for _, r := range variant {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' || r == '.' {
			continue
		}
		return false
	}
	return true
}

func (a *API) adminAuthorized(w http.ResponseWriter, r *http.Request) bool {
	token := bearerToken(r)
	if token == "" {
		w.Header().Set("WWW-Authenticate", "Bearer")
		writeError(w, http.StatusUnauthorized, "未授权")
		return false
	}
	_, ok, err := a.sessions.Validate(r.Context(), token)
	if err != nil {
		log.Printf("validate admin session failed: %v", err)
		writeError(w, http.StatusServiceUnavailable, "服务暂不可用")
		return false
	}
	if !ok {
		w.Header().Set("WWW-Authenticate", "Bearer")
		writeError(w, http.StatusUnauthorized, "未授权")
		return false
	}
	return true
}

func (a *API) handleAdminLogin(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 8<<10)
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式不正确")
		return
	}
	username := strings.TrimSpace(req.Username)
	if username == "" || req.Password == "" || utf8.RuneCountInString(username) > 64 || len([]byte(req.Password)) > 72 {
		writeError(w, http.StatusBadRequest, "请输入有效的用户名和密码")
		return
	}

	if a.loginLimiter != nil {
		allowed, retryAfter, err := a.loginLimiter.Allow(r.Context(), "admin-login:"+clientIP(r, a.trustProxy))
		if err != nil {
			log.Printf("admin login limiter unavailable: %v", err)
		} else if !allowed {
			seconds := int(retryAfter.Seconds())
			if seconds < 1 {
				seconds = 1
			}
			w.Header().Set("Retry-After", strconv.Itoa(seconds))
			writeError(w, http.StatusTooManyRequests, fmt.Sprintf("尝试过于频繁，请 %d 分钟后再试", (seconds+59)/60))
			return
		}
	}

	user, err := a.users.FindAdmin(r.Context(), username)
	if err != nil {
		if !errors.Is(err, sql.ErrNoRows) {
			log.Printf("find admin failed: %v", err)
			writeError(w, http.StatusInternalServerError, "登录失败，请稍后再试")
			return
		}
		writeError(w, http.StatusUnauthorized, "用户名或密码不正确")
		return
	}
	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)); err != nil {
		writeError(w, http.StatusUnauthorized, "用户名或密码不正确")
		return
	}
	token, expiresAt, err := a.sessions.Create(r.Context(), user.Username)
	if err != nil {
		log.Printf("create admin session failed: %v", err)
		writeError(w, http.StatusInternalServerError, "登录失败，请稍后再试")
		return
	}
	log.Printf("admin login ok user=%s", user.Username)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":        true,
		"token":     token,
		"username":  user.Username,
		"expiresAt": expiresAt.UTC().Format(time.RFC3339),
	})
}

func (a *API) handleAdminLogout(w http.ResponseWriter, r *http.Request) {
	if !a.adminAuthorized(w, r) {
		return
	}
	token := bearerToken(r)
	if err := a.sessions.Delete(r.Context(), token); err != nil {
		log.Printf("delete admin session failed: %v", err)
		writeError(w, http.StatusServiceUnavailable, "服务暂不可用")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *API) handleAdminList(w http.ResponseWriter, r *http.Request) {
	if !a.adminAuthorized(w, r) {
		return
	}
	query := r.URL.Query()
	status := strings.TrimSpace(query.Get("status"))
	if status != "" && !validStatuses[status] {
		writeError(w, http.StatusBadRequest, "状态参数不正确")
		return
	}
	limit := 50
	if raw := query.Get("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 200 {
			writeError(w, http.StatusBadRequest, "limit 需在 1–200 之间")
			return
		}
		limit = n
	}
	offset := 0
	if raw := query.Get("offset"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 0 {
			writeError(w, http.StatusBadRequest, "offset 需为非负整数")
			return
		}
		offset = n
	}
	items, total, err := a.store.List(r.Context(), status, limit, offset)
	if err != nil {
		log.Printf("list feedback failed: %v", err)
		writeError(w, http.StatusInternalServerError, "读取失败，请稍后再试")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items":  items,
		"total":  total,
		"limit":  limit,
		"offset": offset,
	})
}

func (a *API) handleAdminUpdateStatus(w http.ResponseWriter, r *http.Request) {
	if !a.adminAuthorized(w, r) {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusBadRequest, "反馈编号不正确")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4<<10)
	var req struct {
		Status string `json:"status"`
	}
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "请求格式不正确")
		return
	}
	status := strings.TrimSpace(req.Status)
	if !validStatuses[status] {
		writeError(w, http.StatusBadRequest, "状态不正确")
		return
	}
	ok, err := a.store.UpdateStatus(r.Context(), id, status)
	if err != nil {
		log.Printf("update feedback status failed: %v", err)
		writeError(w, http.StatusInternalServerError, "更新失败，请稍后再试")
		return
	}
	if !ok {
		writeError(w, http.StatusNotFound, "反馈不存在")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func validateFeedback(req FeedbackRequest) (NewFeedback, error) {
	kind := strings.TrimSpace(strings.ToLower(req.Kind))
	if !validKinds[kind] {
		return NewFeedback{}, errors.New("请选择反馈类型")
	}
	title := strings.TrimSpace(req.Title)
	if n := utf8.RuneCountInString(title); n < 2 || n > 120 {
		return NewFeedback{}, errors.New("标题需为 2–120 个字")
	}
	content := strings.TrimSpace(req.Content)
	if n := utf8.RuneCountInString(content); n < 5 || n > 5000 {
		return NewFeedback{}, errors.New("详细描述需为 5–5000 个字")
	}
	contact := strings.TrimSpace(req.Contact)
	if utf8.RuneCountInString(contact) > 200 {
		return NewFeedback{}, errors.New("联系方式不能超过 200 个字")
	}
	appVersion := strings.TrimSpace(req.AppVersion)
	if utf8.RuneCountInString(appVersion) > 32 {
		return NewFeedback{}, errors.New("应用版本不能超过 32 个字")
	}
	platform := strings.TrimSpace(req.Platform)
	if utf8.RuneCountInString(platform) > 32 {
		return NewFeedback{}, errors.New("平台信息不能超过 32 个字")
	}
	pageURL := normalizePageURL(req.PageURL)
	if utf8.RuneCountInString(pageURL) > 512 {
		return NewFeedback{}, errors.New("来源页面地址过长")
	}
	return NewFeedback{
		Kind:       kind,
		Title:      title,
		Content:    content,
		Contact:    contact,
		AppVersion: appVersion,
		Platform:   platform,
		PageURL:    pageURL,
	}, nil
}

func clientIP(r *http.Request, trustProxy bool) string {
	if trustProxy {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			if first := strings.TrimSpace(strings.Split(xff, ",")[0]); first != "" {
				return first
			}
		}
		if realIP := strings.TrimSpace(r.Header.Get("X-Real-IP")); realIP != "" {
			return realIP
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil {
		return host
	}
	return r.RemoteAddr
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]any{"ok": false, "error": message})
}
