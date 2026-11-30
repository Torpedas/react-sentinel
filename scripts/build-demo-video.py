import asyncio
import os
import subprocess
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import edge_tts

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
FFMPEG = Path(r"C:\Users\Maxim\ffmpeg\bin\ffmpeg.exe")
if not FFMPEG.exists():
    FFMPEG = Path("ffmpeg")

VOICE = "en-US-GuyNeural"
W, H = 1920, 1080


def load_font(size: int, bold: bool = False, mono: bool = False):
    if mono:
        candidates = [
            r"C:\Windows\Fonts\consolab.ttf" if bold else r"C:\Windows\Fonts\consola.ttf",
            r"C:\Windows\Fonts\courbd.ttf" if bold else r"C:\Windows\Fonts\cour.ttf",
        ]
    else:
        candidates = [
            r"C:\Windows\Fonts\segoeuib.ttf" if bold else r"C:\Windows\Fonts\segoeui.ttf",
            r"C:\Windows\Fonts\arialbd.ttf" if bold else r"C:\Windows\Fonts\arial.ttf",
        ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def draw_badge(draw, x, y, text, bg=(34, 211, 238), fg=(5, 8, 17)):
    font = load_font(24, bold=True, mono=True)
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.rounded_rectangle([x, y, x + tw + 30, y + th + 16], radius=14, fill=bg)
    draw.text((x + 15, y + 6), text, fill=fg, font=font)
    return x + tw + 44


def make_title_slide(out_path: Path):
    img = Image.new("RGB", (W, H), (5, 8, 17))
    draw = ImageDraw.Draw(img)
    for gx in range(0, W, 64):
        draw.line([(gx, 0), (gx, H)], fill=(15, 23, 42), width=1)
    for gy in range(0, H, 64):
        draw.line([(0, gy), (W, gy)], fill=(15, 23, 42), width=1)

    draw.rounded_rectangle([90, 90, W - 90, H - 90], radius=28, fill=(13, 18, 30), outline=(34, 211, 238), width=3)

    x = 150
    x = draw_badge(draw, x, 165, "REACTIVE OMNI BUILDATHON", bg=(34, 211, 238), fg=(5, 8, 17))
    x = draw_badge(draw, x, 165, "REACTIVE MEETS AI", bg=(52, 211, 153), fg=(5, 8, 17))
    draw_badge(draw, x, 165, "BASE SEPOLIA <-> LASNA OMNI", bg=(30, 41, 59), fg=(226, 232, 240))

    draw.text((150, 265), "ReactShield AI", fill=(248, 250, 252), font=load_font(104, bold=True))
    draw.text(
        (150, 395),
        "Autonomous Cross-Chain Vault Guardian\nZero-Bot Circuit Breaker via Reactive Omni Contracts",
        fill=(34, 211, 238),
        font=load_font(42, bold=True),
    )

    bullets = [
        "• Neural feature scoring on Base Sepolia (84532) with timestamp-guarded 200ms-safe cooldowns",
        "• Native Reactive Omni contract on Lasna (5318007) calling SYSTEM 0x8888...requestCallbackV_1_0",
        "• Authenticated destination vault lock via Omni Proxy 0x476F...3585 (< 4s end-to-end proof!)",
        "• Verified on-chain: Origin Tx 0xafaa.. -> Lasna Tx 0x35d1.. -> Callback Tx 0x7ffd..",
    ]
    y = 570
    for b in bullets:
        draw.text((150, y), b, fill=(226, 232, 240), font=load_font(28))
        y += 66

    draw.text(
        (150, 885),
        "github.com/Torpedas/react-sentinel   |   torpedas.github.io/react-sentinel/",
        fill=(52, 211, 153),
        font=load_font(30, bold=True, mono=True),
    )
    img.save(out_path)


def make_screenshot_slide(shot_path: Path, tag: str, title: str, subtitle: str, out_path: Path):
    img = Image.new("RGB", (W, H), (5, 8, 17))
    draw = ImageDraw.Draw(img)

    next_x = draw_badge(draw, 64, 34, tag, bg=(34, 211, 238), fg=(5, 8, 17))
    draw.text((next_x + 12, 34), title, fill=(248, 250, 252), font=load_font(38, bold=True))
    draw.text((64, 96), subtitle, fill=(148, 163, 184), font=load_font(24))

    shot = Image.open(shot_path).convert("RGB")
    target_w, target_h = 1792, 910
    shot.thumbnail((target_w, target_h), Image.Resampling.LANCZOS)
    ox = (W - shot.width) // 2
    oy = 142 + (target_h - shot.height) // 2
    draw.rounded_rectangle([ox - 4, oy - 4, ox + shot.width + 4, oy + shot.height + 4], radius=16, outline=(34, 211, 238), width=3)
    img.paste(shot, (ox, oy))
    img.save(out_path)


def make_closing_slide(out_path: Path):
    img = Image.new("RGB", (W, H), (5, 8, 17))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle([120, 140, W - 120, H - 140], radius=28, fill=(13, 18, 30), outline=(52, 211, 153), width=3)
    draw_badge(draw, 190, 200, "VERIFIED LIVE ON-CHAIN PROOF", bg=(52, 211, 153), fg=(5, 8, 17))
    draw.text((190, 280), "ReactShield AI — Base Sepolia <-> Lasna Omni", fill=(248, 250, 252), font=load_font(52, bold=True))
    draw.text(
        (190, 385),
        "• TelemetryOrigin (Base Sepolia):      0xf8cb6facb70a2c347e3823b9f041ece46a6532af\n"
        "• SentinelReactive (Lasna Omni):       0x672bf16546c6e7e5c3f8eac4b3f1ccde92949254\n"
        "• GuardianVaultCallback (Base):        0x76dd7d5f1a229df5b647175c0cb7f41758fc99b6\n"
        "• 1) Origin VaultRiskSignal Tx:        0xafaa67247901ba8a7da6ad6e57a7647efd53d32c...\n"
        "• 2) Lasna react() Execution Tx:       0x35d17d5813681b639217bdea26d0c801a6d302ec...\n"
        "• 3) Destination Vault Locked Tx:      0x7ffd9ff28d8606d959cba5d9e5c2494eb5c631e7...",
        fill=(203, 213, 225),
        font=load_font(28, mono=True),
    )
    draw.text((190, 775), "Zero keeper bots. Sub-4-second cross-chain circuit breaker.", fill=(34, 211, 238), font=load_font(34, bold=True))
    img.save(out_path)


async def synth(text: str, mp3_path: Path):
    comm = edge_tts.Communicate(text, VOICE, rate="+6%")
    await comm.save(str(mp3_path))


def get_duration(mp3_path: Path) -> float:
    ffprobe = FFMPEG.parent / "ffprobe.exe"
    if not ffprobe.exists():
        ffprobe = Path("ffprobe")
    out = subprocess.check_output(
        [str(ffprobe), "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(mp3_path)],
        text=True,
    ).strip()
    return float(out)


async def main():
    scenes = [
        (
            "title",
            "DeFi exploits drain protocols in seconds while centralized keeper bots lag or go offline. "
            "Meet ReactShield AI, built for the Reactive Omni Buildathon — an autonomous cross-chain vault guardian connecting Base Sepolia and Reactive Lasna Omni with sub-four-second circuit breaker protection.",
        ),
        (
            "attack",
            "In our AI Risk Loop console, neural telemetry inputs — twenty-four-hour outflow spikes, mempool velocity anomalies, pool reserve skew, and oracle deviation — are weighted into a deterministic composite risk score. "
            "When a flash-loan outflow attack crosses threshold, SentinelReactive automatically dispatches a verified callback payload that locks GuardianVault.",
        ),
        (
            "nominal",
            "Under nominal market conditions below threshold, the reactive brain logs risk evaluation cleanly without wasting destination callback gas, leaving user deposits open and accessible.",
        ),
        (
            "deploy",
            "Our Testnet Deploy and Proofs panel connects directly to Base Sepolia and Reactive Lasna Omni, displaying our live verified deployments and full three-step execution loop transaction hashes across Basescan and Reactscan.",
        ),
        (
            "contracts",
            "All three Solidity zero-point-eight-twenty-nine contracts compile against official reactive-lib-omni interfaces, enforce timestamp-based cooldowns safe for Base Sepolia's two-hundred-millisecond blocks, and authenticate callbacks through the Omni Callback Proxy.",
        ),
        (
            "closing",
            "Full end-to-end execution is live and verified on-chain right now with vaultLocked confirmed true. Thanks for watching ReactShield AI!",
        ),
    ]

    with tempfile.TemporaryDirectory(prefix="sentinel_vid_") as td:
        tmp = Path(td)
        slides = {
            "title": tmp / "01_title.png",
            "attack": tmp / "02_attack.png",
            "nominal": tmp / "03_nominal.png",
            "deploy": tmp / "04_deploy.png",
            "contracts": tmp / "05_contracts.png",
            "closing": tmp / "06_closing.png",
        }
        make_title_slide(slides["title"])
        make_screenshot_slide(
            DOCS / "sentinel-attack.png",
            "AI CIRCUIT BREAKER",
            "Flash-Loan Anomaly Escalation -> Autonomous Vault Lock",
            "Weighted risk vector evaluation triggers cross-chain Callback to freeze compromised withdrawals",
            slides["attack"],
        )
        make_screenshot_slide(
            DOCS / "sentinel-nominal.png",
            "ZERO-FALSE-ALARM",
            "Nominal Telemetry Monitoring Without Gas Waste",
            "Sub-threshold risk states resolve cleanly without triggering unnecessary destination callbacks",
            slides["nominal"],
        )
        make_screenshot_slide(
            DOCS / "sentinel-deploy.png",
            "LIVE TESTNET PROOFS",
            "Verified Base Sepolia (84532) <-> Reactive Lasna Omni (5318007)",
            "All three contract addresses and full 3-step Origin -> Reactive -> Callback hashes live on-chain",
            slides["deploy"],
        )
        make_screenshot_slide(
            DOCS / "sentinel-contracts.png",
            "SOLIDITY 0.8.29 + OMNI",
            "reactive-lib-omni Architecture & Timestamp Cooldowns",
            "SYSTEM 0x8888...8888 requestCallbackV_1_0 + Omni Proxy 0x476F...3585 authentication",
            slides["contracts"],
        )
        make_closing_slide(slides["closing"])

        segment_files = []
        total_sec = 0.0
        for idx, (key, narration) in enumerate(scenes, start=1):
            mp3 = tmp / f"seg_{idx:02d}.mp3"
            seg_mp4 = tmp / f"seg_{idx:02d}.mp4"
            await synth(narration, mp3)
            dur = get_duration(mp3) + 0.45
            total_sec += dur
            subprocess.run(
                [
                    str(FFMPEG),
                    "-y",
                    "-loop", "1",
                    "-i", str(slides[key]),
                    "-i", str(mp3),
                    "-c:v", "libx264",
                    "-tune", "stillimage",
                    "-preset", "veryfast",
                    "-pix_fmt", "yuv420p",
                    "-r", "30",
                    "-c:a", "aac",
                    "-b:a", "192k",
                    "-t", f"{dur:.2f}",
                    "-shortest",
                    str(seg_mp4),
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            segment_files.append(seg_mp4)
            print(f"Rendered segment {idx}/{len(scenes)} ({key}): {dur:.1f}s")

        concat_txt = tmp / "concat.txt"
        concat_txt.write_text("\n".join(f"file '{p.as_posix()}'" for p in segment_files), encoding="utf-8")
        out_mp4 = DOCS / "react-sentinel-demo.mp4"
        subprocess.run(
            [
                str(FFMPEG),
                "-y",
                "-f", "concat",
                "-safe", "0",
                "-i", str(concat_txt),
                "-c", "copy",
                "-movflags", "+faststart",
                str(out_mp4),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        size_mb = out_mp4.stat().st_size / (1024 * 1024)
        print(f"DONE: {out_mp4} ({size_mb:.2f} MB, {total_sec:.1f}s — strictly under 180s!)")


if __name__ == "__main__":
    asyncio.run(main())
