-- Stream Alerts: per-streamer ping switch (off = alert posts, nobody pinged)
ALTER TABLE "StreamSubscription" ADD COLUMN "pingEnabled" BOOLEAN NOT NULL DEFAULT true;
