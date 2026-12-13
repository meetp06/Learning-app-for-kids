import functools
import io
import pathlib

from PIL import Image, ImageDraw, ImageFont

from curio.run import Standing

WIDTH, HEIGHT = 1080, 1350  # 4:5 — tallest aspect that survives every feed
MARGIN = 80

# Bushido Paper — matches the app's design tokens (mobile/src/theme.ts) so a
# shared card reads as the same product as the screen it came from.
BG = (255, 248, 246)  # paper surface (#fff8f6)
FG = (44, 22, 14)  # ink / on-surface (#2c160e)
ACCENT = (186, 26, 32)  # crimson brush (#ba1a20)
MUTED = (120, 119, 111)  # outline / muted (#78776f)
TRACK = (201, 198, 189)  # progress-bar groove (#c9c6bd)

ASSETS = pathlib.Path(__file__).parent / "assets"
FONT_FILE = ASSETS / "Inter-Variable.ttf"
TOPIC_MAX_CHARS = 42  # beyond this the topic overflows the card width


@functools.lru_cache(maxsize=16)
def _font(weight: str, size: int) -> ImageFont.FreeTypeFont:
    # One bundled variable font, weight selected per call. Bundled (not system)
    # so the card renders identically in dev, CI, and prod. Cached because
    # render_card is on the request path and truetype()+set_variation is slow.
    font = ImageFont.truetype(str(FONT_FILE), size)
    font.set_variation_by_name(weight)  # "Bold" | "Regular" — see get_variation_names()
    return font


def card_headline(standing: Standing) -> str:
    """The line that has to earn the screenshot."""
    if standing.kind == "percentile":
        return f"Beat {standing.value}% of climbers"
    # No fabricated percentile. First-climber is a better hook anyway.
    return "First climber on this topic"


def _fit(topic: str) -> str:
    if len(topic) <= TOPIC_MAX_CHARS:
        return topic
    return topic[: TOPIC_MAX_CHARS - 1].rstrip() + "…"


def render_card(topic: str, depth: int, tier_count: int, standing: Standing) -> bytes:
    image = Image.new("RGB", (WIDTH, HEIGHT), BG)
    draw = ImageDraw.Draw(image)

    bold = lambda size: _font("Bold", size)
    regular = lambda size: _font("Regular", size)

    # Crimson brush rule across the top — the bushido accent.
    draw.rectangle([0, 0, WIDTH, 12], fill=ACCENT)

    draw.text((MARGIN, 190), "I GOT TO", font=regular(34), fill=MUTED)
    # The brag number. Biggest thing on the card by a wide margin — it is what
    # someone reads from a thumbnail in a feed.
    draw.text((MARGIN, 240), f"LEVEL {depth}", font=bold(150), fill=ACCENT)
    draw.text((MARGIN, 430), _fit(topic).upper(), font=bold(52), fill=FG)
    draw.text((MARGIN, 520), card_headline(standing), font=regular(38), fill=MUTED)

    # Progress bar: depth out of the full ladder.
    bar_y, bar_w, bar_h = 620, WIDTH - (MARGIN * 2), 22
    draw.rounded_rectangle(
        [MARGIN, bar_y, MARGIN + bar_w, bar_y + bar_h], radius=11, fill=TRACK
    )
    filled = int(bar_w * depth / tier_count)
    if filled > 0:
        draw.rounded_rectangle(
            [MARGIN, bar_y, MARGIN + filled, bar_y + bar_h], radius=11, fill=ACCENT
        )
    draw.text((MARGIN, bar_y + 44), f"{depth} of {tier_count}", font=regular(28), fill=MUTED)

    draw.text((MARGIN, HEIGHT - 190), "how deep can you go?", font=bold(46), fill=FG)
    draw.text((MARGIN, HEIGHT - 120), "curio.app", font=regular(34), fill=ACCENT)

    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()
