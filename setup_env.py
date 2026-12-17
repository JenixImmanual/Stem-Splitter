import os
import sys
import shutil
import subprocess

def check_ffmpeg():
    print("Checking FFmpeg...")
    # 1. Check if ffmpeg is in PATH
    ffmpeg_path = shutil.which("ffmpeg")
    if ffmpeg_path:
        print(f"-> FFmpeg found in PATH: {ffmpeg_path}")
        return True

    # 2. Try static-ffmpeg package fallback
    try:
        import static_ffmpeg
        print("-> static-ffmpeg library detected. Initializing static FFmpeg binaries...")
        static_ffmpeg.add_paths()
        # Verify it was added successfully
        ffmpeg_path = shutil.which("ffmpeg")
        if ffmpeg_path:
            print(f"-> FFmpeg successfully configured via static-ffmpeg: {ffmpeg_path}")
            return True
    except ImportError:
        print("-> static-ffmpeg package not imported.")
        
    print("WARNING: FFmpeg was not found on your system. Demucs requires FFmpeg.")
    print("Please install FFmpeg globally or ensure 'static-ffmpeg' is installed via pip.")
    return False

def check_python_environment():
    print("\nChecking Python Dependencies...")
    
    # Check PyTorch
    try:
        import torch
        print(f"-> PyTorch version: {torch.__version__}")
        if torch.cuda.is_available():
            print(f"-> CUDA GPU acceleration is AVAILABLE. Device: {torch.cuda.get_device_name(0)}")
        else:
            print("-> CUDA GPU acceleration is NOT available. Demucs will run on CPU (which will be slower).")
    except ImportError:
        print("-> PyTorch is not installed. Please install PyTorch.")

    # Check Torchaudio
    try:
        import torchaudio
        print(f"-> Torchaudio version: {torchaudio.__version__}")
    except ImportError:
        print("-> Torchaudio is not installed.")

    # Check Demucs
    try:
        import demucs
        print(f"-> Demucs is installed successfully!")
    except ImportError:
        print("-> Demucs is not installed. Please run: pip install demucs")

    # Check Flask
    try:
        import flask
        import flask_cors
        print("-> Flask and Flask-CORS are installed!")
    except ImportError:
        print("-> Flask or Flask-CORS is not installed.")

if __name__ == "__main__":
    print("=== StemSplit Environment Setup Check ===")
    check_ffmpeg()
    check_python_environment()
    print("=========================================")
