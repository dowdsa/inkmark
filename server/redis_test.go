package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"
)

func openTestRedis(t *testing.T) *redis.Client {
	t.Helper()
	addr := strings.TrimSpace(os.Getenv("INKMARK_TEST_REDIS_ADDR"))
	if addr == "" {
		addr = "127.0.0.1:6379"
	}
	client := redis.NewClient(&redis.Options{
		Addr:     addr,
		Password: os.Getenv("INKMARK_TEST_REDIS_PASSWORD"),
	})
	ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
	defer cancel()
	if err := client.Ping(ctx).Err(); err != nil {
		_ = client.Close()
		t.Skipf("redis unavailable at %s: %v", addr, err)
	}
	t.Cleanup(func() { _ = client.Close() })
	return client
}

// 每个进程、每次运行用独立前缀：并发跑 go test 时不会互相看到对方的计数
func uniquePrefix(t *testing.T, base string) string {
	t.Helper()
	return fmt.Sprintf("inkmark:test:%s:%d-%d:", base, os.Getpid(), time.Now().UnixNano())
}

func cleanupRedisPrefix(t *testing.T, client *redis.Client, prefix string) {
	t.Helper()
	ctx := context.Background()
	var cursor uint64
	for {
		keys, next, err := client.Scan(ctx, cursor, prefix+"*", 100).Result()
		if err != nil {
			return
		}
		if len(keys) > 0 {
			_ = client.Del(ctx, keys...).Err()
		}
		cursor = next
		if cursor == 0 {
			return
		}
	}
}

func TestRedisLimiterAtomicWindow(t *testing.T) {
	rdb := openTestRedis(t)
	prefix := uniquePrefix(t, "rl")
	cleanupRedisPrefix(t, rdb, prefix)
	t.Cleanup(func() { cleanupRedisPrefix(t, rdb, prefix) })

	limiter := NewRedisLimiterWithPrefix(rdb, 2, time.Hour, prefix)
	ctx := context.Background()
	for i := 0; i < 2; i++ {
		allowed, _, err := limiter.Allow(ctx, "203.0.113.5")
		if err != nil || !allowed {
			t.Fatalf("call %d allowed=%v err=%v", i, allowed, err)
		}
	}
	allowed, retryAfter, err := limiter.Allow(ctx, "203.0.113.5")
	if err != nil || allowed {
		t.Fatalf("third call allowed=%v err=%v", allowed, err)
	}
	if retryAfter <= 0 || retryAfter > time.Hour {
		t.Fatalf("retryAfter = %v", retryAfter)
	}
	sum := sha256.Sum256([]byte("203.0.113.5"))
	key := prefix + hex.EncodeToString(sum[:])
	ttl, err := rdb.TTL(ctx, key).Result()
	if err != nil || ttl <= 0 || ttl > time.Hour {
		t.Fatalf("ttl = %v err = %v", ttl, err)
	}
}

func TestRedisLimiterRepairsKeyWithoutTTL(t *testing.T) {
	rdb := openTestRedis(t)
	prefix := uniquePrefix(t, "rl-repair")
	cleanupRedisPrefix(t, rdb, prefix)
	t.Cleanup(func() { cleanupRedisPrefix(t, rdb, prefix) })

	sum := sha256.Sum256([]byte("198.51.100.8"))
	key := prefix + hex.EncodeToString(sum[:])
	if err := rdb.Set(context.Background(), key, "999", 0).Err(); err != nil {
		t.Fatal(err)
	}
	limiter := NewRedisLimiterWithPrefix(rdb, 2, time.Hour, prefix)
	allowed, _, err := limiter.Allow(context.Background(), "198.51.100.8")
	if err != nil || allowed {
		t.Fatalf("already over limit should deny, allowed=%v err=%v", allowed, err)
	}
	ttl, err := rdb.TTL(context.Background(), key).Result()
	if err != nil || ttl <= 0 || ttl > time.Hour {
		t.Fatalf("stale key TTL was not repaired: ttl=%v err=%v", ttl, err)
	}
}

func TestRedisSessionLifecycleAndDeleteAll(t *testing.T) {
	rdb := openTestRedis(t)
	prefix := uniquePrefix(t, "session")
	t.Cleanup(func() { cleanupRedisPrefix(t, rdb, prefix) })

	store := NewRedisSessionStoreWithPrefix(rdb, time.Hour, prefix)
	ctx := context.Background()

	token, expiresAt, err := store.Create(ctx, "admin")
	if err != nil || token == "" || expiresAt.Before(time.Now().UTC()) {
		t.Fatalf("create token=%q expires=%v err=%v", token, expiresAt, err)
	}
	username, ok, err := store.Validate(ctx, token)
	if err != nil || !ok || username != "admin" {
		t.Fatalf("validate username=%q ok=%v err=%v", username, ok, err)
	}
	if err := store.Delete(ctx, token); err != nil {
		t.Fatal(err)
	}
	if _, ok, _ := store.Validate(ctx, token); ok {
		t.Fatal("deleted token should not validate")
	}

	token2, _, err := store.Create(ctx, "admin")
	if err != nil {
		t.Fatal(err)
	}
	if err := store.DeleteAll(ctx); err != nil {
		t.Fatal(err)
	}
	if _, ok, _ := store.Validate(ctx, token2); ok {
		t.Fatal("DeleteAll should revoke sessions")
	}
}
