package main

import (
	"context"
	"database/sql"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"
)

func TestFillDayStats(t *testing.T) {
	today := time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC)
	got := fillDayStats([]DayStat{{Date: "2026-12-20", Count: 2}}, today, 3)
	if len(got) != 3 {
		t.Fatalf("len = %d", len(got))
	}
	if got[0].Date != "2026-12-19" || got[0].Count != 0 || got[1].Date != "2026-12-20" || got[1].Count != 2 || got[2].Date != "2026-12-21" || got[2].Count != 0 {
		t.Fatalf("days = %+v", got)
	}
}

func TestMySQLAnalyticsIntegration(t *testing.T) {
	rawDSN := strings.TrimSpace(os.Getenv("INKMARK_TEST_MYSQL_DSN"))
	if rawDSN == "" {
		t.Skip("set INKMARK_TEST_MYSQL_DSN to run MySQL integration test")
	}
	dsn, err := mysql.ParseDSN(rawDSN)
	if err != nil {
		t.Fatalf("parse test DSN: %v", err)
	}
	dsn.ParseTime = true
	db, err := sql.Open("mysql", dsn.FormatDSN())
	if err != nil {
		t.Fatalf("open mysql: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		t.Skipf("mysql unavailable: %v", err)
	}
	for _, stmt := range []string{
		`CREATE TEMPORARY TABLE page_views (day DATE NOT NULL, path VARCHAR(64) NOT NULL, count BIGINT UNSIGNED NOT NULL DEFAULT 0, PRIMARY KEY (day, path))`,
		`CREATE TEMPORARY TABLE downloads (day DATE NOT NULL, platform VARCHAR(32) NOT NULL, variant VARCHAR(64) NOT NULL, count BIGINT UNSIGNED NOT NULL DEFAULT 0, PRIMARY KEY (day, platform, variant))`,
	} {
		if _, err := db.ExecContext(ctx, stmt); err != nil {
			t.Fatalf("create temporary table: %v", err)
		}
	}
	store := &MySQLStore{db: db}
	if err := store.AddPageView(ctx, "2026-12-21", "/"); err != nil {
		t.Fatal(err)
	}
	if err := store.AddPageView(ctx, "2026-12-21", "/"); err != nil {
		t.Fatal(err)
	}
	if err := store.AddPageView(ctx, "2026-12-20", "/feedback.html"); err != nil {
		t.Fatal(err)
	}
	if err := store.AddDownload(ctx, "2026-12-21", "windows", "x64"); err != nil {
		t.Fatal(err)
	}
	if err := store.AddDownload(ctx, "2026-12-21", "windows", "x64"); err != nil {
		t.Fatal(err)
	}
	if err := store.AddDownload(ctx, "2026-12-21", "macos", "mac-arm64"); err != nil {
		t.Fatal(err)
	}
	stats, err := store.GetAnalyticsStats(ctx, time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC), 7)
	if err != nil {
		t.Fatal(err)
	}
	if stats.Pageviews.Total != 3 || stats.Pageviews.Today != 2 {
		t.Fatalf("pageviews = %+v", stats.Pageviews)
	}
	if stats.Downloads.Total != 3 || stats.Downloads.Today != 3 {
		t.Fatalf("downloads = %+v", stats.Downloads)
	}
	if len(stats.Downloads.Platforms) != 2 || stats.Downloads.Platforms[0].Platform != "windows" || stats.Downloads.Platforms[0].Count != 2 {
		t.Fatalf("platforms = %+v", stats.Downloads.Platforms)
	}
	if len(stats.Downloads.Series) != 2 {
		t.Fatalf("series = %+v", stats.Downloads.Series)
	}
}
