package main

import (
	"context"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/go-sql-driver/mysql"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
)

//go:embed migrations/*.sql
var migrationFS embed.FS

type Config struct {
	Addr             string
	MySQLDSN         string
	RedisAddr        string
	RedisPassword    string
	RedisDB          int
	AdminUsername    string
	AdminPassword    string
	AdminSessionTTL  time.Duration
	AdminLoginLimit  int
	AdminLoginWindow time.Duration
	AllowedOrigins   []string
	RateLimit        int
	TrackLimit       int
	RateWindow       time.Duration
	StatsLocation    *time.Location
	TrustProxy       bool
}

func loadConfig() (Config, error) {
	cfg := Config{
		Addr:          envOr("FEEDBACK_ADDR", ":8080"),
		MySQLDSN:      strings.TrimSpace(os.Getenv("MYSQL_DSN")),
		RedisAddr:     envOr("REDIS_ADDR", "127.0.0.1:6379"),
		RedisPassword: os.Getenv("REDIS_PASSWORD"),
		AdminUsername: envOr("ADMIN_USERNAME", "admin"),
		AdminPassword: os.Getenv("ADMIN_PASSWORD"),
	}
	if cfg.MySQLDSN == "" {
		return cfg, errors.New("缺少环境变量 MYSQL_DSN")
	}
	origins := envOr("ALLOWED_ORIGINS", "https://inkmark.lhaox.com,http://localhost:5173,http://127.0.0.1:5173")
	for _, item := range strings.Split(origins, ",") {
		if o := strings.TrimSpace(item); o != "" {
			cfg.AllowedOrigins = append(cfg.AllowedOrigins, o)
		}
	}
	limit, err := envInt("RATE_LIMIT", 5)
	if err != nil {
		return cfg, err
	}
	cfg.RateLimit = limit
	trackLimit, err := envInt("TRACK_RATE_LIMIT", 120)
	if err != nil {
		return cfg, err
	}
	cfg.TrackLimit = trackLimit
	tzName := envOr("STATS_TIMEZONE", "Asia/Shanghai")
	statsLocation, err := time.LoadLocation(tzName)
	if err != nil {
		return cfg, fmt.Errorf("STATS_TIMEZONE 无效: %w", err)
	}
	cfg.StatsLocation = statsLocation
	window, err := envInt("RATE_WINDOW_SECONDS", 3600)
	if err != nil {
		return cfg, err
	}
	cfg.RateWindow = time.Duration(window) * time.Second
	sessionHours, err := envInt("ADMIN_SESSION_HOURS", 24)
	if err != nil {
		return cfg, err
	}
	cfg.AdminSessionTTL = time.Duration(sessionHours) * time.Hour
	loginLimit, err := envInt("ADMIN_LOGIN_LIMIT", 10)
	if err != nil {
		return cfg, err
	}
	cfg.AdminLoginLimit = loginLimit
	loginWindow, err := envInt("ADMIN_LOGIN_WINDOW_SECONDS", 900)
	if err != nil {
		return cfg, err
	}
	cfg.AdminLoginWindow = time.Duration(loginWindow) * time.Second
	redisDB, err := envIntAllowZero("REDIS_DB", 0)
	if err != nil {
		return cfg, err
	}
	cfg.RedisDB = redisDB
	if raw := strings.TrimSpace(os.Getenv("TRUST_PROXY")); raw != "" {
		trust, err := strconv.ParseBool(raw)
		if err != nil {
			return cfg, fmt.Errorf("TRUST_PROXY 需为 true/false: %w", err)
		}
		cfg.TrustProxy = trust
	}
	return cfg, nil
}

func envOr(name, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(name)); v != "" {
		return v
	}
	return fallback
}

func envInt(name string, fallback int) (int, error) {
	raw := strings.TrimSpace(os.Getenv(name))
	if raw == "" {
		return fallback, nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n <= 0 {
		return 0, fmt.Errorf("%s 需为正整数", name)
	}
	return n, nil
}

func envIntAllowZero(name string, fallback int) (int, error) {
	raw := strings.TrimSpace(os.Getenv(name))
	if raw == "" {
		return fallback, nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < 0 {
		return 0, fmt.Errorf("%s 需为非负整数", name)
	}
	return n, nil
}

func runMigrations(ctx context.Context, db *sql.DB) error {
	if _, err := db.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (
		version VARCHAR(255) NOT NULL,
		applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
		PRIMARY KEY (version)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`); err != nil {
		return fmt.Errorf("创建迁移记录表失败: %w", err)
	}
	applied := make(map[string]bool)
	rows, err := db.QueryContext(ctx, `SELECT version FROM schema_migrations`)
	if err != nil {
		return fmt.Errorf("读取已应用迁移失败: %w", err)
	}
	for rows.Next() {
		var version string
		if err := rows.Scan(&version); err != nil {
			rows.Close()
			return fmt.Errorf("读取已应用迁移失败: %w", err)
		}
		applied[version] = true
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return fmt.Errorf("读取已应用迁移失败: %w", err)
	}
	if err := rows.Close(); err != nil {
		return fmt.Errorf("读取已应用迁移失败: %w", err)
	}

	entries, err := migrationFS.ReadDir("migrations")
	if err != nil {
		return err
	}
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		if !entry.IsDir() && strings.HasSuffix(entry.Name(), ".sql") {
			names = append(names, entry.Name())
		}
	}
	sort.Strings(names)
	for _, name := range names {
		if applied[name] {
			continue
		}
		content, err := migrationFS.ReadFile("migrations/" + name)
		if err != nil {
			return err
		}
		if _, err := db.ExecContext(ctx, string(content)); err != nil {
			return fmt.Errorf("迁移 %s 失败: %w", name, err)
		}
		if _, err := db.ExecContext(ctx,
			`INSERT INTO schema_migrations (version) VALUES (?) ON DUPLICATE KEY UPDATE version = version`, name); err != nil {
			return fmt.Errorf("记录迁移 %s 失败: %w", name, err)
		}
	}
	return nil
}

func main() {
	log.SetFlags(log.LstdFlags | log.LUTC)
	cfg, err := loadConfig()
	if err != nil {
		log.Fatal(err)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	dsn, err := mysql.ParseDSN(cfg.MySQLDSN)
	if err != nil {
		log.Fatalf("解析 MYSQL_DSN 失败: %v", err)
	}
	dsn.ParseTime = true
	// DATETIME 列默认 CURRENT_TIMESTAMP 写的是 MySQL 本地时间；强制连接时区与 Go 解析时区
	// 都为 UTC，避免 DSN 自带的 time_zone/loc 造成 createdAt 偏移。
	dsn.Loc = time.UTC
	if dsn.Params == nil {
		dsn.Params = map[string]string{}
	}
	dsn.Params["time_zone"] = "'+00:00'"
	db, err := sql.Open("mysql", dsn.FormatDSN())
	if err != nil {
		log.Fatalf("打开 MySQL 失败: %v", err)
	}
	defer db.Close()
	db.SetMaxOpenConns(10)
	db.SetMaxIdleConns(5)
	db.SetConnMaxLifetime(5 * time.Minute)
	pingCtx, cancelPing := context.WithTimeout(ctx, 10*time.Second)
	err = db.PingContext(pingCtx)
	cancelPing()
	if err != nil {
		log.Fatalf("连接 MySQL 失败: %v", err)
	}
	migrateCtx, cancelMigrate := context.WithTimeout(ctx, 15*time.Second)
	err = runMigrations(migrateCtx, db)
	cancelMigrate()
	if err != nil {
		log.Fatalf("初始化数据库失败: %v", err)
	}

	rdb := redis.NewClient(&redis.Options{
		Addr:     cfg.RedisAddr,
		Password: cfg.RedisPassword,
		DB:       cfg.RedisDB,
	})
	defer rdb.Close()
	pingCtx, cancelPing = context.WithTimeout(ctx, 5*time.Second)
	err = rdb.Ping(pingCtx).Err()
	cancelPing()
	if err != nil {
		log.Fatalf("连接 Redis 失败: %v", err)
	}

	store := &MySQLStore{db: db}
	sessions := NewRedisSessionStore(rdb, cfg.AdminSessionTTL)
	if cfg.AdminPassword != "" {
		seedCtx, cancelSeed := context.WithTimeout(ctx, 10*time.Second)
		existing, err := store.FindAdmin(seedCtx, cfg.AdminUsername)
		needsUpdate := true
		if err == nil {
			needsUpdate = bcrypt.CompareHashAndPassword([]byte(existing.PasswordHash), []byte(cfg.AdminPassword)) != nil
		} else if !errors.Is(err, sql.ErrNoRows) {
			cancelSeed()
			log.Fatalf("读取管理员账号失败: %v", err)
		}
		if needsUpdate {
			hash, hashErr := bcrypt.GenerateFromPassword([]byte(cfg.AdminPassword), bcrypt.DefaultCost)
			if hashErr != nil {
				cancelSeed()
				log.Fatalf("初始化管理员密码失败（ADMIN_PASSWORD 最长 72 字节）: %v", hashErr)
			}
			// 先撤销旧会话再提交新密码：如果撤销失败，下次启动仍会因密码不同而重试，
			// 不会出现「密码已更新、旧会话还留着」的窗口
			if err = sessions.DeleteAll(seedCtx); err != nil {
				cancelSeed()
				log.Fatalf("撤销旧管理会话失败: %v", err)
			}
			if err = store.UpsertAdmin(seedCtx, cfg.AdminUsername, string(hash)); err != nil {
				cancelSeed()
				log.Fatalf("初始化管理员账号失败: %v", err)
			}
			log.Printf("admin account updated: %s", cfg.AdminUsername)
		} else {
			log.Printf("admin account ready: %s", cfg.AdminUsername)
		}
		stale, err := store.CountAdminsExcept(seedCtx, cfg.AdminUsername)
		if err != nil {
			cancelSeed()
			log.Fatalf("检查旧管理员账号失败: %v", err)
		}
		if stale > 0 {
			// 先撤销旧会话再删旧账号：任一步失败时旧账号仍在，下次启动会重试整套清理
			if err := sessions.DeleteAll(seedCtx); err != nil {
				cancelSeed()
				log.Fatalf("撤销旧管理会话失败: %v", err)
			}
			removed, err := store.DeleteAdminsExcept(seedCtx, cfg.AdminUsername)
			if err != nil {
				cancelSeed()
				log.Fatalf("清理旧管理员账号失败: %v", err)
			}
			log.Printf("removed stale admin accounts: %d", removed)
		}
		cancelSeed()
	} else {
		log.Printf("ADMIN_PASSWORD 未设置：跳过管理员账号初始化")
	}

	origins := make(map[string]bool, len(cfg.AllowedOrigins))
	for _, origin := range cfg.AllowedOrigins {
		origins[origin] = true
	}
	api := &API{
		store:          store,
		analytics:      store,
		limiter:        NewRedisLimiter(rdb, cfg.RateLimit, cfg.RateWindow),
		trackLimiter:   NewRedisLimiterWithPrefix(rdb, cfg.TrackLimit, cfg.RateWindow, "inkmark:track:rate:"),
		loginLimiter:   NewRedisLimiterWithPrefix(rdb, cfg.AdminLoginLimit, cfg.AdminLoginWindow, "inkmark:admin-login:rate:"),
		users:          store,
		sessions:       sessions,
		allowedOrigins: origins,
		trustProxy:     cfg.TrustProxy,
		statsLocation:  cfg.StatsLocation,
		health: func(ctx context.Context) error {
			if err := db.PingContext(ctx); err != nil {
				return fmt.Errorf("mysql: %w", err)
			}
			if err := rdb.Ping(ctx).Err(); err != nil {
				return fmt.Errorf("redis: %w", err)
			}
			return nil
		},
	}
	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           api.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	errCh := make(chan error, 1)
	serverDone := make(chan struct{})
	go func() {
		defer close(serverDone)
		log.Printf("inkmark feedback server listening on %s", cfg.Addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	select {
	case err := <-errCh:
		log.Fatalf("服务启动失败: %v", err)
	case <-ctx.Done():
	}
	shutdownCtx, cancelShutdown := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancelShutdown()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("关闭服务失败: %v", err)
	}
	<-serverDone
	select {
	case err := <-errCh:
		log.Fatalf("服务启动失败: %v", err)
	default:
	}
}
