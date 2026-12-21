package main

import "testing"

func TestLoadConfigTrackLimitAndTimezone(t *testing.T) {
	t.Setenv("MYSQL_DSN", "user:pass@tcp(127.0.0.1:3306)/inkmark_feedback")
	t.Setenv("TRACK_RATE_LIMIT", "33")
	t.Setenv("STATS_TIMEZONE", "Asia/Shanghai")
	cfg, err := loadConfig()
	if err != nil {
		t.Fatalf("loadConfig: %v", err)
	}
	if cfg.TrackLimit != 33 {
		t.Fatalf("TrackLimit = %d", cfg.TrackLimit)
	}
	if cfg.StatsLocation == nil || cfg.StatsLocation.String() != "Asia/Shanghai" {
		t.Fatalf("StatsLocation = %v", cfg.StatsLocation)
	}

	t.Setenv("STATS_TIMEZONE", "Bad/Zone")
	if _, err := loadConfig(); err == nil {
		t.Fatal("invalid STATS_TIMEZONE should fail")
	}
}
