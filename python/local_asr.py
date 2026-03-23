import argparse
import json
import os
import platform
import sys
from pathlib import Path


def read_payload():
    raw = sys.stdin.read().strip()
    if not raw:
        return {}
    return json.loads(raw)


def emit(payload, exit_code=0):
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    sys.stdout.write(json.dumps(payload, ensure_ascii=False))
    sys.exit(exit_code)


def prepend_path(directory: Path):
    current = os.environ.get("PATH", "")
    value = str(directory)
    if value.lower() not in current.lower():
        os.environ["PATH"] = value + os.pathsep + current


def configure_windows_dlls():
    dll_dirs = []

    if os.name != "nt":
        return dll_dirs

    candidates = []
    installed_cuda_versions = []

    cuda_root = Path(r"C:\Program Files\NVIDIA GPU Computing Toolkit\CUDA")
    if cuda_root.exists():
        for version_dir in sorted(cuda_root.glob("v*"), reverse=True):
            bin_dir = version_dir / "bin"
            if bin_dir.exists():
                candidates.append(bin_dir)
                installed_cuda_versions.append(version_dir.name.removeprefix("v"))

    cudnn_root = Path(r"C:\Program Files\NVIDIA\CUDNN")
    if cudnn_root.exists():
        preferred = []
        fallback = []

        for bin_dir in sorted(cudnn_root.glob("v*/bin/*/x64"), reverse=True):
            if not bin_dir.exists():
                continue

            version_name = bin_dir.parent.name
            if version_name in installed_cuda_versions:
                preferred.append(bin_dir)
            else:
                fallback.append(bin_dir)

        candidates.extend(preferred)
        candidates.extend(fallback)

    extra_dirs = os.environ.get("LOCAL_ASR_EXTRA_DLL_DIRS", "")
    if extra_dirs:
        for item in extra_dirs.split(os.pathsep):
            if item.strip():
                candidate = Path(item.strip())
                if candidate.exists():
                    candidates.append(candidate)

    seen = set()
    for directory in candidates:
        normalized = str(directory).lower()
        if normalized in seen:
            continue
        seen.add(normalized)
        prepend_path(directory)
        try:
            os.add_dll_directory(str(directory))
        except (AttributeError, FileNotFoundError, OSError):
            pass
        dll_dirs.append(str(directory))

    return dll_dirs


def import_runtime():
    dll_dirs = configure_windows_dlls()
    import ctranslate2  # noqa: F401
    from faster_whisper import WhisperModel

    return WhisperModel, ctranslate2, dll_dirs


def pick_compute_types(payload):
    raw = payload.get("compute_types") or ["float16", "int8_float16"]
    if isinstance(raw, str):
        items = [item.strip() for item in raw.split(",")]
    else:
        items = [str(item).strip() for item in raw]
    return [item for item in items if item]


def run_health():
    dll_dirs = configure_windows_dlls()
    try:
        _, ctranslate2, _ = import_runtime()
        emit(
            {
                "ready": True,
                "python": sys.version.split()[0],
                "python_executable": sys.executable,
                "platform": platform.platform(),
                "dll_dirs": dll_dirs,
                "ctranslate2_version": ctranslate2.__version__,
            }
        )
    except Exception as error:
        emit(
            {
                "ready": False,
                "python": sys.version.split()[0],
                "python_executable": sys.executable,
                "platform": platform.platform(),
                "dll_dirs": dll_dirs,
                "error": str(error),
            }
        )


def load_model(payload):
    WhisperModel, _, dll_dirs = import_runtime()
    model_name = payload.get("model") or "large-v3"
    device = payload.get("device") or "cuda"
    download_root = payload.get("download_root") or None
    compute_types = pick_compute_types(payload)
    last_error = None

    for compute_type in compute_types:
        try:
            model = WhisperModel(
                model_name,
                device=device,
                compute_type=compute_type,
                download_root=download_root,
            )
            return model, compute_type, dll_dirs
        except Exception as error:
            last_error = error

    raise last_error


def run_prefetch(payload):
    model, compute_type, dll_dirs = load_model(payload)
    emit(
        {
            "ok": True,
            "model": payload.get("model") or "large-v3",
            "device": payload.get("device") or "cuda",
            "compute_type": compute_type,
            "dll_dirs": dll_dirs,
            "cache_ready": True,
        }
    )


def run_transcribe(payload):
    audio_path = payload.get("audio_path")
    if not audio_path:
      raise ValueError("缺少 audio_path")

    model, compute_type, dll_dirs = load_model(payload)
    language = payload.get("language") or None
    beam_size = int(payload.get("beam_size") or 5)

    segments, info = model.transcribe(
        audio_path,
        language=language,
        beam_size=beam_size,
        vad_filter=True,
        condition_on_previous_text=False,
        word_timestamps=False,
    )

    segment_list = []
    text_parts = []
    for index, segment in enumerate(segments, start=1):
        text = (segment.text or "").strip()
        if not text:
            continue
        text_parts.append(text)
        segment_list.append(
            {
                "id": index,
                "start": float(segment.start),
                "end": float(segment.end),
                "text": text,
            }
        )

    emit(
        {
            "ok": True,
            "text": "\n".join(text_parts),
            "segments": segment_list,
            "language": getattr(info, "language", None),
            "language_probability": getattr(info, "language_probability", None),
            "duration": getattr(info, "duration", None),
            "model": payload.get("model") or "large-v3",
            "device": payload.get("device") or "cuda",
            "compute_type": compute_type,
            "dll_dirs": dll_dirs,
        }
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", required=True, choices=["health", "prefetch", "transcribe"])
    args = parser.parse_args()
    payload = read_payload()

    try:
        if args.mode == "health":
            run_health()
        if args.mode == "prefetch":
            run_prefetch(payload)
        if args.mode == "transcribe":
            run_transcribe(payload)
    except Exception as error:
        emit({"ok": False, "error": str(error)}, exit_code=1)


if __name__ == "__main__":
    main()
