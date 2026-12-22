"""Figures for docs/summary-en.md (needs requirements-figures.txt).

docs/figures/completeness.png: recovery of injected transits in the blind CVZ search, per period and
planet radius, for the 4.7 pipeline (event pairs only) and the current one (with folded BLS seeds).
Only the 24 stars the search marks as searchable (6 h noise <= 500 ppm) are shown.
"""

import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

# Ordinal radius ramp (one hue, light -> dark), validated for a white surface.
RAMP = ["#84b9f3", "#338ced", "#1b64be", "#0e3d7e"]
TEXT, MUTED, GRID = "#191919", "#666666", "#e6e6e6"


def panel(ax, data, title):
    periods, radii = data["periods"], data["radiiEarth"]
    grid = data["gridSearchable"]
    ends = []
    for colour, r in zip(RAMP, radii):
        frac = [grid[f"{p}d_{r}Re"]["recovered"] / max(1, grid[f"{p}d_{r}Re"]["observable"]) for p in periods]
        ax.plot(periods, frac, color=colour, lw=2, marker="o", ms=6, mec="white", mew=1.5, label=f"{r} R$_\\oplus$")
        ends.append([frac[-1], r])
    # Direct labels at the line ends, pushed apart so close lines stay readable.
    ends.sort()
    for i in range(1, len(ends)):
        ends[i][0] = max(ends[i][0], ends[i - 1][0] + 0.07)
    for y, r in ends:
        ax.annotate(
            f"{r} R$_\\oplus$", (periods[-1] * 1.08, y), va="center", color=TEXT, fontsize=9, annotation_clip=False
        )
    ax.set_xscale("log")
    ax.set_xticks(periods)
    ax.set_xticklabels([str(p) for p in periods])
    ax.xaxis.set_minor_formatter(matplotlib.ticker.NullFormatter())
    ax.xaxis.set_minor_locator(matplotlib.ticker.NullLocator())
    ax.set_ylim(0, 1)
    ax.set_xlim(periods[0] * 0.85, periods[-1] * 1.6)
    ax.set_title(title, color=TEXT, fontsize=10, loc="left")
    ax.set_xlabel("Injected period (days)", color=MUTED, fontsize=9)
    ax.grid(axis="y", color=GRID, lw=0.8)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_color(GRID)
    ax.tick_params(colors=MUTED, labelsize=9)


def main():
    old = json.loads(Path("data/duo-search/completeness-4.7.json").read_text(encoding="utf8"))
    new = json.loads(Path("data/duo-search/completeness.json").read_text(encoding="utf8"))
    fig, axes = plt.subplots(1, 2, figsize=(9, 3.6), sharey=True, dpi=150)
    panel(axes[0], old, "Event pairs only (4.7)")
    panel(axes[1], new, "With folded BLS seeds (4.8)")
    axes[0].set_ylabel("Fraction recovered", color=MUTED, fontsize=9)
    axes[0].yaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(1.0))
    fig.suptitle(
        f"Blind CVZ search: injection-recovery on {new['searchableStars']} searchable stars, "
        f"{new['repeats']} trials per star and cell",
        color=TEXT,
        fontsize=10,
        x=0.01,
        ha="left",
    )
    fig.tight_layout()
    Path("docs/figures").mkdir(parents=True, exist_ok=True)
    fig.savefig("docs/figures/completeness.png", facecolor="white")
    print("docs/figures/completeness.png")


if __name__ == "__main__":
    main()
