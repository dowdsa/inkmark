package main

import (
	"context"
	"database/sql"
	"fmt"
	"sort"
	"time"
)

type DayStat struct {
	Date  string `json:"date"`
	Count int64  `json:"count"`
}

type PlatformStat struct {
	Platform string `json:"platform"`
	Count    int64  `json:"count"`
}

type PageviewStats struct {
	Total int64     `json:"total"`
	Today int64     `json:"today"`
	Days  []DayStat `json:"days"`
}

type PlatformSeries struct {
	Platform string    `json:"platform"`
	Days     []DayStat `json:"days"`
}

type DownloadStats struct {
	Total     int64            `json:"total"`
	Today     int64            `json:"today"`
	Days      []DayStat        `json:"days"`
	Platforms []PlatformStat   `json:"platforms"`
	Series    []PlatformSeries `json:"series"`
}

type AnalyticsStats struct {
	Pageviews PageviewStats `json:"pageviews"`
	Downloads DownloadStats `json:"downloads"`
}

type AnalyticsStore interface {
	AddPageView(ctx context.Context, day, path string) error
	AddDownload(ctx context.Context, day, platform, variant string) error
	GetAnalyticsStats(ctx context.Context, today time.Time, days int) (AnalyticsStats, error)
}

func (s *MySQLStore) AddPageView(ctx context.Context, day, path string) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO page_views (day, path, count) VALUES (?, ?, 1)
		 ON DUPLICATE KEY UPDATE count = count + 1`, day, path)
	return err
}

func (s *MySQLStore) AddDownload(ctx context.Context, day, platform, variant string) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO downloads (day, platform, variant, count) VALUES (?, ?, ?, 1)
		 ON DUPLICATE KEY UPDATE count = count + 1`, day, platform, variant)
	return err
}

type analyticsQuerier interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
}

func (s *MySQLStore) GetAnalyticsStats(ctx context.Context, today time.Time, days int) (AnalyticsStats, error) {
	if days < 1 {
		days = 1
	}
	start := today.AddDate(0, 0, -(days - 1)).Format("2006-01-02")
	todayKey := today.Format("2006-01-02")
	stats := AnalyticsStats{
		Pageviews: PageviewStats{},
		Downloads: DownloadStats{},
	}

	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return stats, err
	}
	defer tx.Rollback()

	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(count), 0) FROM page_views`).Scan(&stats.Pageviews.Total); err != nil {
		return stats, err
	}
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(count), 0) FROM page_views WHERE day = ?`, todayKey).Scan(&stats.Pageviews.Today); err != nil {
		return stats, err
	}
	stats.Pageviews.Days, err = dailyStats(ctx, tx, "page_views", start)
	if err != nil {
		return stats, err
	}

	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(count), 0) FROM downloads`).Scan(&stats.Downloads.Total); err != nil {
		return stats, err
	}
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(count), 0) FROM downloads WHERE day = ?`, todayKey).Scan(&stats.Downloads.Today); err != nil {
		return stats, err
	}
	stats.Downloads.Days, err = dailyStats(ctx, tx, "downloads", start)
	if err != nil {
		return stats, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT platform, COALESCE(SUM(count), 0) FROM downloads GROUP BY platform ORDER BY SUM(count) DESC, platform`)
	if err != nil {
		return stats, err
	}
	stats.Downloads.Platforms = make([]PlatformStat, 0)
	for rows.Next() {
		var item PlatformStat
		if err := rows.Scan(&item.Platform, &item.Count); err != nil {
			rows.Close()
			return stats, err
		}
		stats.Downloads.Platforms = append(stats.Downloads.Platforms, item)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return stats, err
	}
	if err := rows.Close(); err != nil {
		return stats, err
	}

	seriesRows, err := tx.QueryContext(ctx,
		`SELECT DATE_FORMAT(day, '%Y-%m-%d'), platform, COALESCE(SUM(count), 0)
		 FROM downloads WHERE day >= ? GROUP BY day, platform ORDER BY platform, day`, start)
	if err != nil {
		return stats, err
	}
	series := make(map[string][]DayStat)
	for seriesRows.Next() {
		var date, platform string
		var count int64
		if err := seriesRows.Scan(&date, &platform, &count); err != nil {
			seriesRows.Close()
			return stats, err
		}
		series[platform] = append(series[platform], DayStat{Date: date, Count: count})
	}
	if err := seriesRows.Err(); err != nil {
		seriesRows.Close()
		return stats, err
	}
	if err := seriesRows.Close(); err != nil {
		return stats, err
	}
	stats.Downloads.Series = make([]PlatformSeries, 0, len(series))
	for platform, days := range series {
		stats.Downloads.Series = append(stats.Downloads.Series, PlatformSeries{Platform: platform, Days: days})
	}
	sort.Slice(stats.Downloads.Series, func(i, j int) bool {
		return stats.Downloads.Series[i].Platform < stats.Downloads.Series[j].Platform
	})
	if err := tx.Commit(); err != nil {
		return stats, err
	}
	return stats, nil
}

func fillDayStats(existing []DayStat, today time.Time, days int) []DayStat {
	if days <= 0 {
		return []DayStat{}
	}
	byDate := make(map[string]int64, len(existing))
	for _, item := range existing {
		byDate[item.Date] = item.Count
	}
	result := make([]DayStat, 0, days)
	for i := days - 1; i >= 0; i-- {
		date := today.AddDate(0, 0, -i).Format("2006-01-02")
		result = append(result, DayStat{Date: date, Count: byDate[date]})
	}
	return result
}

func dailyStats(ctx context.Context, q analyticsQuerier, table, start string) ([]DayStat, error) {
	switch table {
	case "page_views", "downloads":
	default:
		return nil, fmt.Errorf("dailyStats: unsupported table %q", table)
	}
	query := `SELECT DATE_FORMAT(day, '%Y-%m-%d'), COALESCE(SUM(count), 0)
		FROM ` + table + ` WHERE day >= ? GROUP BY day ORDER BY day`
	rows, err := q.QueryContext(ctx, query, start)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make([]DayStat, 0)
	for rows.Next() {
		var item DayStat
		if err := rows.Scan(&item.Date, &item.Count); err != nil {
			return nil, err
		}
		result = append(result, item)
	}
	return result, rows.Err()
}

var _ AnalyticsStore = (*MySQLStore)(nil)
