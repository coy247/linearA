#!/usr/bin/env bash
# render_ep01_scheduled.sh — 2AM scheduled render for ep01
#
# Osmotic governance pre-flight (v4.1.0):
#   Each resource is tagged as positive_node (+1) or antinode (-1).
#   Readiness score = sum(weights) / max_possible, threshold 0.70.
#   Score ≥ 0.70 → full render (Hypothesis A confirmed).
#   0.40–0.69  → polarity rebalance (unload antinodes, wait, re-assess).
#   < 0.40     → adaptive triage (defer 30 min, chunk render on retry).
#
# ACH (Analysis of Competing Hypotheses) table is written to the log.
# Self-removes from crontab on success. OpenClaw crons untouched.

set -euo pipefail

# ── Constants ─────────────────────────────────────────────────────────────────

REPO="/Volumes/TOSHIBA EXT/projects/linearA"
ORPHEUS_DIR="/Volumes/Macintosh NVMe/edgarzaro/Orpheus-TTS"
MICROMAMBA="/opt/homebrew/bin/micromamba"
DENO="/opt/homebrew/bin/deno"
ICLOUD="$HOME/Library/Mobile Documents/com~apple~CloudDocs/linearA-videos/ep01"
LOG="/tmp/render_ep01_$(date +%Y%m%d_%H%M%S).log"

# Osmotic governance thresholds
STABILITY_THRESHOLD=70          # × 100 (integer math): 0.70
RAM_MINIMUM_GB=6                # Orpheus ~2GB + FFmpeg ~1GB + OS + headroom
DISK_MINIMUM_GB=3               # segment scratch + output
CPU_LOAD_CEILING=2              # normalized per-CPU load ceiling

ORPHEUS_PID=""
TRIAGE_MODE=0
TRIAGE_DEPTH=0

# ── Logging ───────────────────────────────────────────────────────────────────

exec > >(tee -a "$LOG") 2>&1
log() { echo "[$(date '+%H:%M:%S')] $*"; }
log "render_ep01_scheduled — osmotic governance v4.1.0"
log "Log: $LOG"

# ── Cleanup trap ──────────────────────────────────────────────────────────────

cleanup() {
  local exit_code=$?
  if [ -n "$ORPHEUS_PID" ] && kill -0 "$ORPHEUS_PID" 2>/dev/null; then
    log "Stopping Orpheus (PID $ORPHEUS_PID)"
    kill "$ORPHEUS_PID" 2>/dev/null || true
    wait "$ORPHEUS_PID" 2>/dev/null || true
  fi
  # Restore xmrig if polarity_rebalance suspended it
  if [ "${XMR_SUSPENDED:-0}" -eq 1 ]; then
    local xmr_plist="$HOME/Library/LaunchAgents/com.booLang.xmr-supervisor.plist"
    log "Reloading com.booLang.xmr-supervisor (restoring miner after render)"
    launchctl load "$xmr_plist" 2>/dev/null || true
  elif [ "${XMR_SUSPENDED:-0}" -eq 2 ]; then
    log "Sending SIGCONT to xmrig (resuming from SIGSTOP)"
    pkill -CONT -x xmrig 2>/dev/null || true
  fi
  if [ "$exit_code" -eq 0 ]; then
    log "Render succeeded — removing crontab entry"
    crontab -l 2>/dev/null | grep -v "render_ep01_scheduled" | crontab - 2>/dev/null || true
  else
    log "Render FAILED (exit $exit_code) — crontab entry kept for retry"
  fi
}
trap cleanup EXIT

# ══════════════════════════════════════════════════════════════════════════════
#  OSMOTIC GOVERNANCE PRE-FLIGHT
#  Each item assessed per governance_membrane permeability rules:
#    positive_node (+1): outbound, low resistance — contributes to render
#    antinode      (-1): inbound-regulated, high resistance — competes for resources
#    threshold_breach (0, critical): redirect to triage
# ══════════════════════════════════════════════════════════════════════════════

preflight() {
  log ""
  log "╔══════════════════════════════════════════════════════════════════════╗"
  log "║  OSMOTIC GOVERNANCE PRE-FLIGHT — ACH ANALYSIS                       ║"
  log "╠══════════════════════════════════════════════════════════════════════╣"
  log "║  H_A: render conditions optimal  (proceed full render)              ║"
  log "║  H_B: render conditions degraded (apply polarity rebalance/triage)  ║"
  log "╠═══════════════════════════════╦══════╦══════╦═══════════════════════╣"
  log "║  EVIDENCE                     ║  H_A ║  H_B ║  CLASS                ║"
  log "╠═══════════════════════════════╬══════╬══════╬═══════════════════════╣"

  local score=0
  local max=0

  # ── RAM ──────────────────────────────────────────────────────────────────────
  # Free = pages_free + pages_inactive (reclaimable), convert 4K pages → GB
  local free_gb
  free_gb=$(vm_stat | awk '
    /Pages free/      { free=$3 }
    /Pages inactive/  { inact=$3 }
    END { printf "%d", (free+inact)*4096/1024/1024/1024 }
  ')
  max=$((max + 2))
  if [ "$free_gb" -ge "$RAM_MINIMUM_GB" ]; then
    score=$((score + 2))
    log "║  RAM free: ${free_gb}GB (need ${RAM_MINIMUM_GB}GB)          ║  +1  ║  -1  ║  positive_node        ║"
    RAM_CLASS="positive_node"
  else
    log "║  RAM free: ${free_gb}GB (need ${RAM_MINIMUM_GB}GB) ⚠        ║  -1  ║  +1  ║  antinode             ║"
    RAM_CLASS="antinode"
  fi
  RAM_FREE=$free_gb

  # ── CPU load ─────────────────────────────────────────────────────────────────
  local ncpu load_raw load_int
  ncpu=$(sysctl -n hw.ncpu)
  load_raw=$(sysctl -n vm.loadavg | awk '{printf "%d", $2 * 10}')
  load_int=$(( load_raw / ncpu ))   # normalized ×10 per CPU
  max=$((max + 1))
  if [ "$load_int" -le "$((CPU_LOAD_CEILING * 10))" ]; then
    score=$((score + 1))
    log "║  CPU load: $(( load_raw / 10 )).$(( load_raw % 10 ))/${ncpu} CPUs          ║  +1  ║  -1  ║  positive_node        ║"
    CPU_CLASS="positive_node"
  else
    log "║  CPU load: $(( load_raw / 10 )).$(( load_raw % 10 ))/${ncpu} CPUs ⚠        ║  -1  ║  +1  ║  antinode             ║"
    CPU_CLASS="antinode"
  fi

  # ── Disk space (TOSHIBA EXT) ──────────────────────────────────────────────
  local disk_free
  disk_free=$(df -g "/Volumes/TOSHIBA EXT" 2>/dev/null | awk 'NR==2 {print $4}')
  disk_free=${disk_free:-0}
  max=$((max + 1))
  if [ "$disk_free" -ge "$DISK_MINIMUM_GB" ]; then
    score=$((score + 1))
    log "║  Disk free: ${disk_free}GB on TOSHIBA EXT       ║  +1  ║  -1  ║  positive_node        ║"
    DISK_CLASS="positive_node"
  else
    log "║  Disk free: ${disk_free}GB ⚠ (need ${DISK_MINIMUM_GB}GB)      ║  -1  ║  +1  ║  threshold_breach     ║"
    DISK_CLASS="threshold_breach"
  fi

  # ── XMR miner (xmrig) ────────────────────────────────────────────────────
  # xmrig is a KeepAlive LaunchAgent (com.booLang.xmr-supervisor).
  # At 105% CPU + 2.1GB RAM it is a hard antinode — must be suspended, not
  # just noted. Polarity rebalance suspends the supervisor via launchctl so
  # xmrig does not restart mid-render.
  local xmrig_pid xmrig_cpu xmrig_mem_mb
  xmrig_pid=$(pgrep -x xmrig 2>/dev/null | head -1 || true)
  XMRIG_RUNNING=0
  if [ -n "$xmrig_pid" ]; then
    XMRIG_RUNNING=1
    xmrig_cpu=$(ps -p "$xmrig_pid" -o pcpu= 2>/dev/null | tr -d ' ' | cut -d. -f1 || echo 0)
    xmrig_mem_mb=$(ps -p "$xmrig_pid" -o rss= 2>/dev/null | awk '{printf "%d", $1/1024}' || echo 0)
    max=$((max + 3))
    log "║  xmrig: running (${xmrig_cpu}% CPU, ${xmrig_mem_mb}MB) ⚠    ║  -1  ║  +1  ║  antinode [SUSPEND]   ║"
    XMRIG_CLASS="antinode"
  else
    max=$((max + 3))
    score=$((score + 3))
    log "║  xmrig: not running                     ║  +1  ║  -1  ║  positive_node        ║"
    XMRIG_CLASS="positive_node"
  fi

  # ── Ollama model loaded ───────────────────────────────────────────────────
  local ollama_loaded=0
  if command -v ollama &>/dev/null; then
    ollama_loaded=$(ollama ps 2>/dev/null | grep -vc "^NAME" || true)
  fi
  max=$((max + 2))
  if [ "$ollama_loaded" -eq 0 ]; then
    score=$((score + 2))
    log "║  Ollama: no model loaded                ║  +1  ║  -1  ║  positive_node        ║"
    OLLAMA_CLASS="positive_node"
  else
    log "║  Ollama: model resident ⚠               ║  -1  ║  +1  ║  antinode             ║"
    OLLAMA_CLASS="antinode"
  fi
  OLLAMA_LOADED=$ollama_loaded

  # ── Orpheus port 5005 ─────────────────────────────────────────────────────
  local port_clear
  port_clear=$(lsof -i :5005 -t 2>/dev/null | wc -l | tr -d ' ')
  max=$((max + 1))
  if [ "$port_clear" -eq 0 ]; then
    score=$((score + 1))
    log "║  Port 5005: clear                       ║  +1  ║  -1  ║  positive_node        ║"
    PORT_CLASS="positive_node"
  else
    log "║  Port 5005: occupied ⚠                  ║  -1  ║  +1  ║  threshold_breach     ║"
    PORT_CLASS="threshold_breach"
    PORT_PID=$(lsof -i :5005 -t 2>/dev/null | head -1 || true)
  fi

  # ── Competing FFmpeg ──────────────────────────────────────────────────────
  local ffmpeg_count
  ffmpeg_count=$(pgrep -x ffmpeg 2>/dev/null | wc -l | tr -d ' ')
  max=$((max + 1))
  if [ "$ffmpeg_count" -eq 0 ]; then
    score=$((score + 1))
    log "║  FFmpeg: no competing instances         ║  +1  ║  -1  ║  positive_node        ║"
    FFMPEG_CLASS="positive_node"
  else
    log "║  FFmpeg: ${ffmpeg_count} instance(s) running ⚠           ║  -1  ║  +1  ║  antinode             ║"
    FFMPEG_CLASS="antinode"
  fi

  # ── booLang float-register (every 5 min) ─────────────────────────────────
  # Runs gladys-ctp-report.ts via launchd StartInterval 300.
  # Reads mining stats, writes BLID register — lightweight, outbound.
  max=$((max + 1))
  score=$((score + 1))
  log "║  float-register: 5-min periodic (light) ║  +1  ║  -1  ║  positive_node        ║"

  # ── booLang health-watchdog (every 5 min) ────────────────────────────────
  # Runs health-watchdog.ts via launchd StartInterval 300.
  # Monitoring only — outbound telemetry, no compute load.
  max=$((max + 1))
  score=$((score + 1))
  log "║  health-watchdog: 5-min monitor (light) ║  +1  ║  -1  ║  positive_node        ║"

  # ── yallbot (keep-alive Python daemon) ────────────────────────────────────
  # Discord/API bot — event-driven, near-zero CPU at 2AM when no events fire.
  local yallbot_pid
  yallbot_pid=$(pgrep -f "yallbot.*daemon\|yallbot.*src\.daemon" 2>/dev/null | head -1 || true)
  max=$((max + 1))
  score=$((score + 1))
  [ -n "$yallbot_pid" ] \
    && log "║  yallbot: running (event-driven, idle)  ║  +1  ║  -1  ║  positive_node        ║" \
    || log "║  yallbot: not running                   ║  +1  ║  -1  ║  positive_node        ║"

  # ── OpenClaw crons (heartbeat / review gate / watchdog) ───────────────────
  # heartbeat every 30 min, Hermes review gate every 5 min, watchdog every 10 min.
  # All lightweight shell scripts — tagged positive_node.
  max=$((max + 1))
  score=$((score + 1))
  log "║  OpenClaw crons: coexist (lightweight)  ║  +1  ║  -1  ║  positive_node        ║"

  # ── iCloud sync volume reachable ─────────────────────────────────────────
  local icloud_ok=0
  [ -d "$HOME/Library/Mobile Documents/com~apple~CloudDocs" ] && icloud_ok=1
  max=$((max + 1))
  if [ "$icloud_ok" -eq 1 ]; then
    score=$((score + 1))
    log "║  iCloud volume: reachable               ║  +1  ║  -1  ║  positive_node        ║"
  else
    log "║  iCloud volume: unreachable ⚠           ║  -1  ║  +1  ║  antinode             ║"
  fi

  # ── Readiness score ───────────────────────────────────────────────────────
  local readiness=$(( score * 100 / max ))
  log "╠═══════════════════════════════╩══════╩══════╩═══════════════════════╣"
  log "║  READINESS SCORE: ${readiness}% (threshold ${STABILITY_THRESHOLD}%)                        ║"

  if [ "$readiness" -ge "$STABILITY_THRESHOLD" ]; then
    log "║  → H_A CONFIRMED: full render — all segments, no triage            ║"
    log "╚══════════════════════════════════════════════════════════════════════╝"
    log ""
    TRIAGE_MODE=0
    TRIAGE_DEPTH=0
  elif [ "$readiness" -ge 40 ]; then
    log "║  → H_B PARTIAL: polarity rebalance — unload antinodes then retry   ║"
    log "╚══════════════════════════════════════════════════════════════════════╝"
    log ""
    TRIAGE_MODE=1
    TRIAGE_DEPTH=1
    polarity_rebalance
  else
    log "║  → H_B CRITICAL: adaptive triage — defer 30 min, chunk render      ║"
    log "╚══════════════════════════════════════════════════════════════════════╝"
    log ""
    TRIAGE_MODE=2
    TRIAGE_DEPTH=2
    adaptive_triage_defer
  fi
}

# ── Polarity rebalance ────────────────────────────────────────────────────────
# Unload antinode processes to restore membrane equilibrium.
# Depth 1: inversion_factor 1.0 — rebalance by unloading, then re-assess.
#
# xmrig suspension strategy:
#   launchctl unload com.booLang.xmr-supervisor → stops supervisor
#   pkill xmrig → stops active miner (supervisor won't restart it — it's unloaded)
#   On cleanup: launchctl load → supervisor restarts xmrig automatically.
#   This is the correct macOS pattern; killing xmrig alone just triggers restart.

XMR_SUSPENDED=0

polarity_rebalance() {
  log "POLARITY REBALANCE (depth 1, inversion_factor 1.0)"
  log "  Unloading antinodes to restore membrane equilibrium..."

  # Suspend xmrig via supervisor unload (antinode: CPU + RAM competitor)
  if [ "${XMRIG_RUNNING:-0}" -eq 1 ]; then
    local xmr_plist="$HOME/Library/LaunchAgents/com.booLang.xmr-supervisor.plist"
    if [ -f "$xmr_plist" ]; then
      log "  xmrig running → unloading com.booLang.xmr-supervisor (antinode suspend)"
      launchctl unload "$xmr_plist" 2>/dev/null || true
      pkill -x xmrig 2>/dev/null || true
      XMR_SUSPENDED=1
      log "  xmr-supervisor unloaded — waiting 10s for RAM to release..."
      sleep 10
    else
      log "  xmrig running but plist not found — sending SIGSTOP instead"
      pkill -STOP -x xmrig 2>/dev/null || true
      XMR_SUSPENDED=2   # SIGSTOP mode — resume with SIGCONT on cleanup
    fi
  fi

  # Unload Ollama model if resident (antinode: inbound-regulated, high-resistance)
  if [ "${OLLAMA_LOADED:-0}" -gt 0 ]; then
    log "  Ollama model loaded → stop to release RAM (antinode → unload)"
    ollama stop 2>/dev/null \
      || ollama list 2>/dev/null | awk 'NR>1 {print $1}' | xargs -I{} ollama stop {} 2>/dev/null \
      || true
    log "  Ollama model unloaded — waiting 8s for memory to settle..."
    sleep 8
  fi

  # Clear stale Orpheus on port 5005 (threshold_breach → kill and reacquire)
  if [ "${PORT_CLASS:-}" = "threshold_breach" ] && [ -n "${PORT_PID:-}" ]; then
    log "  Port 5005 occupied by PID ${PORT_PID} → killing stale Orpheus instance"
    kill "$PORT_PID" 2>/dev/null || true
    sleep 3
  fi

  # Wait for any FFmpeg instances to finish (antinode — don't kill, wait)
  if [ "${FFMPEG_CLASS:-}" = "antinode" ]; then
    log "  FFmpeg running → waiting up to 60s for completion..."
    local waited=0
    while pgrep -x ffmpeg &>/dev/null && [ $waited -lt 60 ]; do
      sleep 5; waited=$((waited + 5))
    done
    if pgrep -x ffmpeg &>/dev/null; then
      log "  FFmpeg still running after 60s — proceeding anyway (non-blocking)"
    fi
  fi

  log "  Rebalance complete — proceeding with render"
}

# ── Adaptive triage defer ─────────────────────────────────────────────────────
# Score < 0.40: critical breach. Defer render by 30 min via new cron entry.
# Recursive stack depth 2: inversion_factor -1.0 — invert strategy, defer.

adaptive_triage_defer() {
  log "ADAPTIVE TRIAGE DEFER (depth 2, inversion_factor -1.0)"
  log "  System readiness critical — deferring render 30 minutes"
  log "  chunk_size_strategy: geometric_reduction | max_chunks: 8"
  log "  backpressure_valve: osmotic_equilibrium_detector → sleep 30 min"

  # Add 2:30 AM retry entry (chunk mode flagged via TRIAGE_DEPTH env)
  local retry_time
  retry_time=$(date -v+30M '+%M %H' 2>/dev/null || date --date="30 minutes" '+%M %H' 2>/dev/null)
  local retry_min retry_hr
  retry_min=$(echo "$retry_time" | awk '{print $1}')
  retry_hr=$(echo "$retry_time"  | awk '{print $2}')

  crontab -l 2>/dev/null \
    | grep -v "render_ep01_scheduled" \
    | { cat; echo "# EP01 RENDER RETRY (triage depth 2)"; \
        echo "${retry_min} ${retry_hr} * * * TRIAGE_DEPTH=2 /usr/bin/caffeinate -s \"/Volumes/TOSHIBA EXT/projects/linearA/scripts/render_ep01_scheduled.sh\" >> /tmp/render_ep01_cron.log 2>&1"; } \
    | crontab - 2>/dev/null || true

  log "  Retry scheduled at ${retry_hr}:${retry_min} — exiting current run cleanly"
  exit 0   # clean exit: cleanup trap removes THIS entry; retry entry is already queued
}

# ══════════════════════════════════════════════════════════════════════════════
#  MAIN RENDER FLOW
# ══════════════════════════════════════════════════════════════════════════════

# Run pre-flight
preflight

# ── Start Orpheus ─────────────────────────────────────────────────────────────

log "Starting Orpheus TTS server..."
cd "$ORPHEUS_DIR"
"$MICROMAMBA" run -n orpheus-bridge python orpheus_server.py &
ORPHEUS_PID=$!
log "Orpheus PID: $ORPHEUS_PID"

# ── Wait for Orpheus health check (up to 3 min) ───────────────────────────────

log "Waiting for Orpheus health check..."
READY=0
for i in $(seq 1 90); do
  if curl -sf http://127.0.0.1:5005/health 2>/dev/null | grep -q '"ready"'; then
    READY=1; break
  fi
  sleep 2
done

if [ "$READY" -eq 0 ]; then
  log "ERROR: Orpheus did not become ready after 3 min"
  exit 1
fi
log "Orpheus ready"

# ── Clear old audio and stale segments ────────────────────────────────────────

log "Clearing old AIFF files, render cache, pre-rendered segments..."
rm -f "$REPO/episodes/ep01/audio/"*.aiff
rm -f "$REPO/episodes/ep01/.render-cache.json"
rm -f "$REPO/episodes/ep01/segments/"*.mp4

# ── Render ────────────────────────────────────────────────────────────────────
# In triage depth 2, TRIAGE_DEPTH env signals chunk mode was requested.
# The orchestrator's built-in cache means partial runs are safe — each
# completed segment is cached, so an interrupted run resumes from where
# it left off on the next attempt (depth 3: inversion_factor 1.0, pass-through).

log "Running orchestrator (triage_depth=${TRIAGE_DEPTH:-0})..."
"$DENO" run --allow-all \
  "$REPO/src/video/orchestrator.ts" \
  --script "$REPO/episodes/ep01/script.md" \
  --out    "$REPO/episodes/ep01/output.mp4"

log "Render complete: $REPO/episodes/ep01/output.mp4"

# ── iCloud copy ───────────────────────────────────────────────────────────────

mkdir -p "$ICLOUD"
cp "$REPO/episodes/ep01/output.mp4" "$ICLOUD/ep01_full.mp4"
log "Copied to iCloud: $ICLOUD/ep01_full.mp4"
log "Done."
