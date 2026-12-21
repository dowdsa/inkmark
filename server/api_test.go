package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"
)

type fakeStore struct {
	created        []NewFeedback
	nextID         int64
	items          []Feedback
	total          int64
	listStatus     string
	listLimit      int
	listOffset     int
	updateOK       bool
	updateID       int64
	updateToStatus string
}

func (f *fakeStore) Create(_ context.Context, input NewFeedback) (int64, error) {
	f.created = append(f.created, input)
	if f.nextID == 0 {
		f.nextID = 1
	}
	return f.nextID, nil
}

func (f *fakeStore) List(_ context.Context, status string, limit, offset int) ([]Feedback, int64, error) {
	f.listStatus, f.listLimit, f.listOffset = status, limit, offset
	return f.items, f.total, nil
}

func (f *fakeStore) UpdateStatus(_ context.Context, id int64, status string) (bool, error) {
	f.updateID, f.updateToStatus = id, status
	return f.updateOK, nil
}

type fakeLimiter struct {
	allowed    bool
	retryAfter time.Duration
	err        error
	calls      int
	lastKey    string
}

func (f *fakeLimiter) Allow(_ context.Context, key string) (bool, time.Duration, error) {
	f.calls++
	f.lastKey = key
	return f.allowed, f.retryAfter, f.err
}

type fakeAdminUsers struct {
	users    map[string]AdminUser
	upserted map[string]string
}

func (f *fakeAdminUsers) FindAdmin(_ context.Context, username string) (AdminUser, error) {
	user, ok := f.users[username]
	if !ok {
		return AdminUser{}, sql.ErrNoRows
	}
	return user, nil
}

func (f *fakeAdminUsers) UpsertAdmin(_ context.Context, username, passwordHash string) error {
	if f.users == nil {
		f.users = map[string]AdminUser{}
	}
	f.users[username] = AdminUser{Username: username, PasswordHash: passwordHash}
	if f.upserted == nil {
		f.upserted = map[string]string{}
	}
	f.upserted[username] = passwordHash
	return nil
}

type fakeAnalytics struct {
	pageviews []string
	downloads []string
	stats     AnalyticsStats
}

func (f *fakeAnalytics) AddPageView(_ context.Context, day, path string) error {
	f.pageviews = append(f.pageviews, day+"|"+path)
	return nil
}

func (f *fakeAnalytics) AddDownload(_ context.Context, day, platform, variant string) error {
	f.downloads = append(f.downloads, day+"|"+platform+"|"+variant)
	return nil
}

func (f *fakeAnalytics) GetAnalyticsStats(_ context.Context, _ time.Time, _ int) (AnalyticsStats, error) {
	return f.stats, nil
}

type fakeSessions struct {
	tokens  map[string]string
	deleted []string
	fail    bool
}

func newFakeSessions() *fakeSessions {
	return &fakeSessions{tokens: map[string]string{}}
}

func (f *fakeSessions) Create(_ context.Context, username string) (string, time.Time, error) {
	if f.fail {
		return "", time.Time{}, errors.New("redis down")
	}
	token := "session-for-" + username
	f.tokens[token] = username
	return token, time.Now().UTC().Add(24 * time.Hour), nil
}

func (f *fakeSessions) Validate(_ context.Context, token string) (string, bool, error) {
	username, ok := f.tokens[token]
	return username, ok, nil
}

func (f *fakeSessions) Delete(_ context.Context, token string) error {
	f.deleted = append(f.deleted, token)
	delete(f.tokens, token)
	return nil
}

func (f *fakeSessions) DeleteAll(_ context.Context) error {
	f.tokens = map[string]string{}
	return nil
}

func newTestAPI(store FeedbackStore, limiter RateLimiter, token string) *API {
	sessions := newFakeSessions()
	if token != "" {
		sessions.tokens[token] = "admin"
	}
	return &API{
		store:          store,
		analytics:      &fakeAnalytics{},
		limiter:        limiter,
		trackLimiter:   &fakeLimiter{allowed: true},
		loginLimiter:   &fakeLimiter{allowed: true},
		users:          &fakeAdminUsers{},
		sessions:       sessions,
		allowedOrigins: map[string]bool{"https://inkmark.lhaox.com": true},
	}
}

func doRequest(api *API, method, path, body, origin, auth string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	if auth != "" {
		req.Header.Set("Authorization", auth)
	}
	rec := httptest.NewRecorder()
	api.Handler().ServeHTTP(rec, req)
	return rec
}

func TestCreateFeedbackSuccess(t *testing.T) {
	store := &fakeStore{nextID: 42}
	limiter := &fakeLimiter{allowed: true}
	api := newTestAPI(store, limiter, "")
	body := `{"kind":"bug","title":"  保存后丢字  ","content":"  输入后切标签再保存，最后几个字没了  ","contact":"me@example.com","appVersion":"0.1.2","platform":"windows","pageUrl":"https://inkmark.lhaox.com/","website":""}`
	rec := doRequest(api, http.MethodPost, "/api/feedback", body, "https://inkmark.lhaox.com", "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var resp map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp["ok"] != true || resp["id"].(float64) != 42 {
		t.Fatalf("unexpected response: %v", resp)
	}
	if len(store.created) != 1 {
		t.Fatalf("created = %d", len(store.created))
	}
	got := store.created[0]
	if got.Title != "保存后丢字" || got.Content != "输入后切标签再保存，最后几个字没了" || got.Kind != "bug" {
		t.Fatalf("unexpected stored feedback: %+v", got)
	}
	if limiter.calls != 1 || limiter.lastKey != "192.0.2.1" {
		t.Fatalf("limiter calls=%d key=%q", limiter.calls, limiter.lastKey)
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "https://inkmark.lhaox.com" {
		t.Fatalf("CORS header = %q", got)
	}
}

func TestCreateFeedbackHoneypotIgnored(t *testing.T) {
	store := &fakeStore{}
	limiter := &fakeLimiter{allowed: true}
	api := newTestAPI(store, limiter, "")
	rec := doRequest(api, http.MethodPost, "/api/feedback", `{"kind":"bug","title":"spam","content":"spam content","website":"http://spam.example"}`, "", "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d", rec.Code)
	}
	if len(store.created) != 0 || limiter.calls != 0 {
		t.Fatalf("honeypot should not store or consume rate limit; created=%d calls=%d", len(store.created), limiter.calls)
	}
}

func TestCreateFeedbackValidation(t *testing.T) {
	cases := []struct {
		name string
		body string
	}{
		{"invalid json", `{"kind":`},
		{"unknown field", `{"kind":"bug","title":"hello","content":"content","extra":"x"}`},
		{"bad kind", `{"kind":"question","title":"hello","content":"content"}`},
		{"short title", `{"kind":"bug","title":"a","content":"content"}`},
		{"short content", `{"kind":"bug","title":"hello","content":"1234"}`},
		{"long contact", `{"kind":"bug","title":"hello","content":"content","contact":"` + strings.Repeat("a", 201) + `"}`},
		{"long chinese page url", `{"kind":"bug","title":"hello","content":"content","pageUrl":"` + strings.Repeat("中", 513) + `"}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			store := &fakeStore{}
			limiter := &fakeLimiter{allowed: true}
			api := newTestAPI(store, limiter, "")
			rec := doRequest(api, http.MethodPost, "/api/feedback", tc.body, "", "")
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
			}
			if len(store.created) != 0 || limiter.calls != 0 {
				t.Fatalf("validation failure should not store or touch limiter")
			}
		})
	}
}

func TestCreateFeedbackRateLimited(t *testing.T) {
	store := &fakeStore{}
	limiter := &fakeLimiter{allowed: false, retryAfter: 90 * time.Second}
	api := newTestAPI(store, limiter, "")
	rec := doRequest(api, http.MethodPost, "/api/feedback", `{"kind":"suggestion","title":"增加导出","content":"希望增加更多导出选项"}`, "", "")
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Retry-After"); got != "90" {
		t.Fatalf("Retry-After = %q", got)
	}
	if len(store.created) != 0 {
		t.Fatalf("rate limited request should not store")
	}
}

func TestCreateFeedbackLimiterErrorFailsOpen(t *testing.T) {
	store := &fakeStore{nextID: 7}
	limiter := &fakeLimiter{allowed: true, err: errors.New("redis down")}
	api := newTestAPI(store, limiter, "")
	rec := doRequest(api, http.MethodPost, "/api/feedback", `{"kind":"other","title":"测试","content":"测试反馈内容"}`, "", "")
	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if len(store.created) != 1 {
		t.Fatalf("created = %d", len(store.created))
	}
}

func TestAdminListAuthAndQuery(t *testing.T) {
	store := &fakeStore{
		items: []Feedback{{ID: 1, Kind: "bug", Title: "标题", Content: "内容", Status: "new"}},
		total: 1,
	}
	api := newTestAPI(store, &fakeLimiter{allowed: true}, "secret-token")

	if rec := doRequest(api, http.MethodGet, "/api/admin/feedbacks", "", "", ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("no auth status = %d", rec.Code)
	}
	if rec := doRequest(api, http.MethodGet, "/api/admin/feedbacks", "", "", "Bearer wrong"); rec.Code != http.StatusUnauthorized {
		t.Fatalf("wrong auth status = %d", rec.Code)
	}
	rec := doRequest(api, http.MethodGet, "/api/admin/feedbacks?status=new&limit=10&offset=5", "", "", "Bearer secret-token")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if store.listStatus != "new" || store.listLimit != 10 || store.listOffset != 5 {
		t.Fatalf("list args = %q %d %d", store.listStatus, store.listLimit, store.listOffset)
	}
	if rec := doRequest(api, http.MethodGet, "/api/admin/feedbacks?limit=999", "", "", "Bearer secret-token"); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad limit status = %d", rec.Code)
	}
	if rec := doRequest(api, http.MethodGet, "/api/admin/feedbacks?status=bad", "", "", "Bearer secret-token"); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad status status = %d", rec.Code)
	}

	noSession := newTestAPI(store, &fakeLimiter{allowed: true}, "")
	if rec := doRequest(noSession, http.MethodGet, "/api/admin/feedbacks", "", "", "Bearer anything"); rec.Code != http.StatusUnauthorized {
		t.Fatalf("unknown session status = %d", rec.Code)
	}
}

func TestAdminLoginLogout(t *testing.T) {
	hash, err := bcrypt.GenerateFromPassword([]byte("correct-password"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	store := &fakeStore{items: []Feedback{{ID: 1, Title: "t", Content: "c", Status: "new"}}, total: 1}
	api := newTestAPI(store, &fakeLimiter{allowed: true}, "")
	api.users = &fakeAdminUsers{users: map[string]AdminUser{
		"admin": {ID: 1, Username: "admin", PasswordHash: string(hash)},
	}}

	rec := doRequest(api, http.MethodPost, "/api/admin/login", `{"username":"admin","password":"wrong"}`, "", "")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("wrong password status = %d, body = %s", rec.Code, rec.Body.String())
	}
	rec = doRequest(api, http.MethodPost, "/api/admin/login", `{"username":"nobody","password":"correct-password"}`, "", "")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unknown user status = %d", rec.Code)
	}
	rec = doRequest(api, http.MethodPost, "/api/admin/login", `{"username":"admin","password":"correct-password"}`, "", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("login status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var login struct {
		OK        bool   `json:"ok"`
		Token     string `json:"token"`
		Username  string `json:"username"`
		ExpiresAt string `json:"expiresAt"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &login); err != nil {
		t.Fatal(err)
	}
	if !login.OK || login.Token == "" || login.Username != "admin" || login.ExpiresAt == "" {
		t.Fatalf("unexpected login response: %+v", login)
	}

	if rec := doRequest(api, http.MethodGet, "/api/admin/feedbacks", "", "", "Bearer "+login.Token); rec.Code != http.StatusOK {
		t.Fatalf("list with session status = %d", rec.Code)
	}
	if rec := doRequest(api, http.MethodPost, "/api/admin/logout", "", "", "Bearer "+login.Token); rec.Code != http.StatusOK {
		t.Fatalf("logout status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if rec := doRequest(api, http.MethodGet, "/api/admin/feedbacks", "", "", "Bearer "+login.Token); rec.Code != http.StatusUnauthorized {
		t.Fatalf("list after logout status = %d", rec.Code)
	}
}

func TestAdminLoginRateLimited(t *testing.T) {
	api := newTestAPI(&fakeStore{}, &fakeLimiter{allowed: true}, "")
	api.loginLimiter = &fakeLimiter{allowed: false, retryAfter: 120 * time.Second}
	rec := doRequest(api, http.MethodPost, "/api/admin/login", `{"username":"admin","password":"whatever"}`, "", "")
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Retry-After"); got != "120" {
		t.Fatalf("Retry-After = %q", got)
	}
}

func TestAdminUpdateStatus(t *testing.T) {
	store := &fakeStore{updateOK: true}
	api := newTestAPI(store, &fakeLimiter{allowed: true}, "secret-token")
	rec := doRequest(api, http.MethodPatch, "/api/admin/feedbacks/12", `{"status":"resolved"}`, "", "Bearer secret-token")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if store.updateID != 12 || store.updateToStatus != "resolved" {
		t.Fatalf("update args = %d %q", store.updateID, store.updateToStatus)
	}
	if rec := doRequest(api, http.MethodPatch, "/api/admin/feedbacks/12", `{"status":"done"}`, "", "Bearer secret-token"); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad status = %d", rec.Code)
	}
	if rec := doRequest(api, http.MethodPatch, "/api/admin/feedbacks/abc", `{"status":"resolved"}`, "", "Bearer secret-token"); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad id = %d", rec.Code)
	}
	store.updateOK = false
	if rec := doRequest(api, http.MethodPatch, "/api/admin/feedbacks/99", `{"status":"closed"}`, "", "Bearer secret-token"); rec.Code != http.StatusNotFound {
		t.Fatalf("missing feedback status = %d", rec.Code)
	}
}

func TestCORSAndHealth(t *testing.T) {
	store := &fakeStore{}
	api := newTestAPI(store, &fakeLimiter{allowed: true}, "")
	healthErr := error(nil)
	api.health = func(context.Context) error { return healthErr }

	rec := doRequest(api, http.MethodOptions, "/api/feedback", "", "https://inkmark.lhaox.com", "")
	if rec.Code != http.StatusNoContent || rec.Header().Get("Access-Control-Allow-Origin") != "https://inkmark.lhaox.com" {
		t.Fatalf("preflight code=%d origin=%q", rec.Code, rec.Header().Get("Access-Control-Allow-Origin"))
	}
	if rec := doRequest(api, http.MethodPost, "/api/feedback", `{}`, "https://evil.example", ""); rec.Code != http.StatusForbidden {
		t.Fatalf("disallowed origin status = %d", rec.Code)
	}
	if rec := doRequest(api, http.MethodPost, "/api/feedback", `{}`, "http://example.com", ""); rec.Code == http.StatusForbidden {
		t.Fatalf("same-origin request should not be rejected as disallowed origin")
	}
	if rec := doRequest(api, http.MethodGet, "/healthz", "", "", ""); rec.Code != http.StatusOK {
		t.Fatalf("health status = %d", rec.Code)
	}
	healthErr = errors.New("db down")
	if rec := doRequest(api, http.MethodGet, "/healthz", "", "", ""); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("unhealthy status = %d", rec.Code)
	}
}

func TestTrackAnalytics(t *testing.T) {
	api := newTestAPI(&fakeStore{}, &fakeLimiter{allowed: true}, "")
	analytics := api.analytics.(*fakeAnalytics)

	rec := doRequest(api, http.MethodPost, "/api/track/pageview", `{"path":"/feedback.html"}`, "https://inkmark.lhaox.com", "")
	if rec.Code != http.StatusNoContent {
		t.Fatalf("pageview status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if len(analytics.pageviews) != 1 || !strings.HasSuffix(analytics.pageviews[0], "|/feedback.html") {
		t.Fatalf("pageviews = %v", analytics.pageviews)
	}
	if rec := doRequest(api, http.MethodPost, "/api/track/pageview", `{"path":"/admin/"}`, "", ""); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid page path status = %d", rec.Code)
	}
	if rec := doRequest(api, http.MethodPost, "/api/track/pageview", `{"path":"/index.html"}`, "", ""); rec.Code != http.StatusNoContent {
		t.Fatalf("index path status = %d", rec.Code)
	}
	if !strings.HasSuffix(analytics.pageviews[1], "|/") {
		t.Fatalf("index path should normalize to /, got %v", analytics.pageviews)
	}

	rec = doRequest(api, http.MethodPost, "/api/track/download", `{"platform":"windows","variant":"x64"}`, "", "")
	if rec.Code != http.StatusNoContent {
		t.Fatalf("download status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if len(analytics.downloads) != 1 || !strings.HasSuffix(analytics.downloads[0], "|windows|x64") {
		t.Fatalf("downloads = %v", analytics.downloads)
	}
	if rec := doRequest(api, http.MethodPost, "/api/track/download", `{"platform":"ios","variant":"x64"}`, "", ""); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid platform status = %d", rec.Code)
	}
	if rec := doRequest(api, http.MethodPost, "/api/track/download", `{"platform":"linux","variant":"../evil"}`, "", ""); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid variant status = %d", rec.Code)
	}
	if rec := doRequest(api, http.MethodPost, "/api/track/download", `{"platform":"windows","variant":"arbitrary-variant"}`, "", ""); rec.Code != http.StatusBadRequest {
		t.Fatalf("unknown variant status = %d", rec.Code)
	}
	if len(analytics.downloads) != 1 {
		t.Fatalf("invalid downloads should not be stored: %v", analytics.downloads)
	}
}

func TestTrackAnalyticsRateLimited(t *testing.T) {
	api := newTestAPI(&fakeStore{}, &fakeLimiter{allowed: true}, "")
	api.trackLimiter = &fakeLimiter{allowed: false, retryAfter: 30 * time.Second}
	rec := doRequest(api, http.MethodPost, "/api/track/pageview", `{"path":"/"}`, "", "")
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if rec.Header().Get("Retry-After") != "30" {
		t.Fatalf("Retry-After = %q", rec.Header().Get("Retry-After"))
	}
	if len(api.analytics.(*fakeAnalytics).pageviews) != 0 {
		t.Fatalf("rate limited tracking should not write")
	}
}

func TestValidateFeedbackPageURLByRune(t *testing.T) {
	base := FeedbackRequest{Kind: "bug", Title: "标题", Content: "反馈内容测试"}
	ok := base
	ok.PageURL = strings.Repeat("中", 512)
	if _, err := validateFeedback(ok); err != nil {
		t.Fatalf("512 runes should be accepted: %v", err)
	}
	tooLong := base
	tooLong.PageURL = strings.Repeat("中", 513)
	if _, err := validateFeedback(tooLong); err == nil {
		t.Fatalf("513 runes should be rejected")
	}
}

func TestClientIPTrustProxy(t *testing.T) {
	newReq := func() *http.Request {
		r := httptest.NewRequest(http.MethodPost, "/api/feedback", nil)
		r.RemoteAddr = "10.0.0.5:12345"
		return r
	}
	r := newReq()
	r.Header.Set("X-Forwarded-For", "1.2.3.4, 198.51.100.7")
	if got := clientIP(r, false); got != "10.0.0.5" {
		t.Fatalf("untrusted proxy ip = %q", got)
	}
	if got := clientIP(r, true); got != "198.51.100.7" {
		t.Fatalf("spoofed left-most xff must be ignored, got %q", got)
	}
	r.Header.Set("X-Real-IP", "203.0.113.9")
	if got := clientIP(r, true); got != "203.0.113.9" {
		t.Fatalf("x-real-ip should win, got %q", got)
	}
	r.Header.Set("X-Real-IP", "not-an-ip")
	r.Header.Set("X-Forwarded-For", "1.2.3.4, not-an-ip")
	if got := clientIP(r, true); got != "1.2.3.4" {
		t.Fatalf("invalid right-most xff should fall back to prior ip, got %q", got)
	}
	r.Header.Set("X-Real-IP", "")
	r.Header.Set("X-Forwarded-For", "1.2.3.4, garbage")
	if got := clientIP(r, true); got != "1.2.3.4" {
		t.Fatalf("fallback xff = %q", got)
	}
	r = newReq()
	r.Header.Set("X-Forwarded-For", "garbage")
	if got := clientIP(r, true); got != "10.0.0.5" {
		t.Fatalf("invalid proxy headers should fall back to remote addr, got %q", got)
	}
}

func TestAdminStats(t *testing.T) {
	api := newTestAPI(&fakeStore{}, &fakeLimiter{allowed: true}, "secret-token")
	analytics := api.analytics.(*fakeAnalytics)
	today := time.Now().UTC().Format("2006-01-02")
	analytics.stats = AnalyticsStats{
		Pageviews: PageviewStats{Total: 12, Today: 3, Days: []DayStat{{Date: today, Count: 3}}},
		Downloads: DownloadStats{
			Total:     4,
			Today:     1,
			Days:      []DayStat{{Date: today, Count: 1}},
			Platforms: []PlatformStat{{"windows", 3}, {"linux", 1}},
			Series:    []PlatformSeries{{Platform: "windows", Days: []DayStat{{Date: today, Count: 2}}}},
		},
	}
	if rec := doRequest(api, http.MethodGet, "/api/admin/stats", "", "", ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("no auth status = %d", rec.Code)
	}
	rec := doRequest(api, http.MethodGet, "/api/admin/stats", "", "", "Bearer secret-token")
	if rec.Code != http.StatusOK {
		t.Fatalf("stats status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var stats AnalyticsStats
	if err := json.Unmarshal(rec.Body.Bytes(), &stats); err != nil {
		t.Fatal(err)
	}
	if stats.Pageviews.Total != 12 || stats.Downloads.Total != 4 || stats.Pageviews.Today != 3 {
		t.Fatalf("unexpected stats: %+v", stats)
	}
	if len(stats.Pageviews.Days) != 7 || len(stats.Downloads.Days) != 7 {
		t.Fatalf("daily series should be filled to 7 days: %d / %d", len(stats.Pageviews.Days), len(stats.Downloads.Days))
	}
	if len(stats.Downloads.Series) != 2 || stats.Downloads.Series[0].Platform != "windows" || stats.Downloads.Series[1].Platform != "linux" {
		t.Fatalf("platform series should be sorted and zero-filled: %+v", stats.Downloads.Series)
	}
	if len(stats.Downloads.Series[0].Days) != 7 || stats.Downloads.Series[0].Days[6].Count != 2 {
		t.Fatalf("windows series = %+v", stats.Downloads.Series[0])
	}
	if stats.Pageviews.Days[6].Date != today || stats.Pageviews.Days[6].Count != 3 {
		t.Fatalf("last day = %+v", stats.Pageviews.Days[6])
	}
	if rec := doRequest(api, http.MethodGet, "/api/admin/stats?days=99", "", "", "Bearer secret-token"); rec.Code != http.StatusBadRequest {
		t.Fatalf("bad days status = %d", rec.Code)
	}
}

func TestAdminStaticPages(t *testing.T) {
	api := newTestAPI(&fakeStore{}, &fakeLimiter{allowed: true}, "")
	rec := doRequest(api, http.MethodGet, "/admin", "", "", "")
	if rec.Code != http.StatusMovedPermanently || rec.Header().Get("Location") != "/admin/" {
		t.Fatalf("redirect status=%d location=%q", rec.Code, rec.Header().Get("Location"))
	}
	rec = doRequest(api, http.MethodGet, "/admin/", "", "", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("/admin/ status=%d", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), "inkmark 管理后台") {
		t.Fatalf("/admin/ body missing title: %s", rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
		t.Fatalf("/admin/ content-type=%q", ct)
	}
	rec = doRequest(api, http.MethodGet, "/admin/assets/missing.js", "", "", "")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("missing asset status=%d", rec.Code)
	}
}
