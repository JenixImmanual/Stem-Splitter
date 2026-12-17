import io
import os
import json
import uuid
import shutil
import zipfile
import tempfile
import threading
import subprocess
from concurrent.futures import ThreadPoolExecutor
from flask import Flask, request, jsonify, send_from_directory, send_file, session
from flask_cors import CORS

app = Flask(__name__, static_folder="static")
app.secret_key = os.environ.get("FLASK_SECRET_KEY", "stemsplit-dev-secret-key-change-me")
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
CORS(app, supports_credentials=True)

# Configuration
UPLOAD_FOLDER = os.path.join(tempfile.gettempdir(), "stemsplit_uploads")
OUTPUT_FOLDER = os.path.join(tempfile.gettempdir(), "stemsplit_separated")
ALLOWED_EXTENSIONS = {"mp3", "wav", "flac", "m4a", "ogg", "mp4", "aac", "wma", "opus"}

os.makedirs(UPLOAD_FOLDER, exist_ok=True)
os.makedirs(OUTPUT_FOLDER, exist_ok=True)

tasks_lock = threading.Lock()
progress_cache: dict[str, dict] = {}


def get_ffmpeg_path():
    ffmpeg_path = shutil.which("ffmpeg")
    if ffmpeg_path:
        return "ffmpeg"

    try:
        import static_ffmpeg
        static_ffmpeg.add_paths()
        ffmpeg_path = shutil.which("ffmpeg")
        if ffmpeg_path:
            return "ffmpeg"
    except ImportError:
        pass

    return "ffmpeg"


def allowed_file(filename):
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS


def guess_mime_type(filename, fallback="application/octet-stream"):
    mime, _ = mimetypes.guess_type(filename)
    return mime or fallback


def get_task_dir(task_id):
    return os.path.join(UPLOAD_FOLDER, task_id)


def get_status_file(task_id):
    return os.path.join(get_task_dir(task_id), "status.json")


def get_stems_dir(task_id):
    task_out_dir = os.path.join(OUTPUT_FOLDER, task_id)
    if os.path.exists(task_out_dir):
        for model_name in os.listdir(task_out_dir):
            potential_dir = os.path.join(task_out_dir, model_name, "original")
            if os.path.exists(potential_dir):
                return potential_dir
    return None


def read_status(task_id):
    with tasks_lock:
        if task_id in progress_cache:
            return dict(progress_cache[task_id])
    status_file = get_status_file(task_id)
    if os.path.exists(status_file):
        try:
            with open(status_file, "r") as f:
                return json.load(f)
        except Exception:
            pass
    return {"status": "unknown", "progress": 0, "error": None}


def write_status(task_id, status_data):
    with tasks_lock:
        progress_cache[task_id] = dict(status_data)
    status_file = get_status_file(task_id)
    os.makedirs(os.path.dirname(status_file), exist_ok=True)
    with open(status_file, "w") as f:
        json.dump(status_data, f)


def cleanup_task_files(task_id):
    with tasks_lock:
        progress_cache.pop(task_id, None)
    shutil.rmtree(get_task_dir(task_id), ignore_errors=True)
    shutil.rmtree(os.path.join(OUTPUT_FOLDER, task_id), ignore_errors=True)


def convert_wav_to_mp3(wav_path, mp3_path):
    ffmpeg_bin = get_ffmpeg_path()
    cmd = [ffmpeg_bin, "-i", wav_path, "-y", "-b:a", "320k", mp3_path]
    try:
        subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, check=True)
        return True
    except Exception as e:
        print(f"Failed to convert {wav_path} to MP3: {str(e)}")
        return False


def run_separation(task_id, input_filepath, original_filename, model_name="htdemucs_ft", stems_count="4"):
    try:
        write_status(task_id, {
            "status": "separating",
            "progress": 20,
            "filename": original_filename,
            "error": None,
        })

        out_dir = os.path.join(OUTPUT_FOLDER, task_id)
        os.makedirs(out_dir, exist_ok=True)

        jobs = str(min(4, os.cpu_count() or 2))
        if stems_count == "2":
            cmd = [
                "python", "-m", "demucs.separate",
                "-n", model_name,
                "--two-stems", "vocals",
                "-j", jobs,
                "--out", out_dir,
                input_filepath,
            ]
        else:
            cmd = [
                "python", "-m", "demucs.separate",
                "-n", model_name,
                "-j", jobs,
                "--out", out_dir,
                input_filepath,
            ]

        print(f"Starting Demucs task {task_id} with command: {' '.join(cmd)}")

        process = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

        while True:
            line = process.stderr.readline()
            if not line and process.poll() is not None:
                break
            if line:
                line_str = line.strip()
                if "%" in line_str:
                    try:
                        parts = line_str.split("%")[0].strip().split()
                        if parts:
                            pct = int(parts[-1])
                            mapped_progress = 20 + int(pct * 0.7)
                            write_status(task_id, {
                                "status": "separating",
                                "progress": mapped_progress,
                                "filename": original_filename,
                                "error": None,
                            })
                    except Exception:
                        pass

        rc = process.wait()

        if rc == 0:
            print(f"Demucs task {task_id} completed successfully. Converting stems to MP3...")
            stems_dir = get_stems_dir(task_id)
            if stems_dir and os.path.exists(stems_dir):
                if stems_count == "2":
                    no_vocals_wav = os.path.join(stems_dir, "no_vocals.wav")
                    instrumental_wav = os.path.join(stems_dir, "instrumental.wav")
                    if os.path.exists(no_vocals_wav):
                        try:
                            os.rename(no_vocals_wav, instrumental_wav)
                        except Exception as e:
                            print(f"Error renaming no_vocals to instrumental: {e}")

                wav_files = [f for f in os.listdir(stems_dir) if f.endswith(".wav")]
                with ThreadPoolExecutor(max_workers=4) as pool:
                    pool.map(
                        lambda fn: convert_wav_to_mp3(
                            os.path.join(stems_dir, fn),
                            os.path.join(stems_dir, f"{fn.rsplit('.', 1)[0]}.mp3"),
                        ),
                        wav_files,
                    )

            write_status(task_id, {
                "status": "completed",
                "progress": 100,
                "filename": original_filename,
                "error": None,
            })
        else:
            stderr_out = process.stderr.read()
            print(f"Demucs task {task_id} failed with return code {rc}. Error: {stderr_out}")
            write_status(task_id, {
                "status": "failed",
                "progress": 100,
                "filename": original_filename,
                "error": f"Separation error (code {rc}): {stderr_out[-200:]}",
            })
    except Exception as e:
        print(f"Exception in separation thread for {task_id}: {str(e)}")
        write_status(task_id, {
            "status": "failed",
            "progress": 100,
            "filename": original_filename,
            "error": f"Exception: {str(e)}",
        })


# --- Static Routes ---

@app.route("/")
def serve_index():
    return send_from_directory(app.static_folder, "index.html")


@app.route("/<path:path>")
def serve_static(path):
    return send_from_directory(app.static_folder, path)


# --- Auth Routes ---

@app.route("/api/auth/me", methods=["GET"])
def auth_me():
    user_id = session.get("user_id")
    username = session.get("username")
    if not user_id:
        return jsonify({"authenticated": False, "user": None})
    return jsonify({
        "authenticated": True,
        "user": {"id": user_id, "username": username},
    })


@app.route("/api/auth/register", methods=["POST"])
def auth_register():
    data = request.get_json(silent=True) or {}
    username = (data.get("username") or "").strip()
    pin = str(data.get("pin") or "").strip()

    if len(username) < 2 or len(username) > 32:
        return jsonify({"error": "Username must be between 2 and 32 characters."}), 400
    if not PIN_REGEX.fullmatch(pin):
        return jsonify({"error": "PIN must be exactly 4 digits (0-9)."}), 400

    try:
        sb = get_supabase()
        existing = sb.table("users").select("id").ilike("username", username).limit(1).execute()
        if existing.data:
            return jsonify({"error": "Username is already taken. Please sign in or pick another."}), 409

        pin_hash = generate_password_hash(pin)
        inserted = sb.table("users").insert({
            "username": username,
            "pin_hash": pin_hash,
        }).execute()

        if not inserted.data:
            return jsonify({"error": "Failed to create account."}), 500

        user = inserted.data[0]
        session["user_id"] = user["id"]
        session["username"] = user["username"]
        session.permanent = True

        return jsonify({
            "user": {"id": user["id"], "username": user["username"]}
        }), 201
    except Exception as e:
        return jsonify({"error": f"Registration failed: {str(e)}"}), 500


@app.route("/api/auth/login", methods=["POST"])
def auth_login():
    data = request.get_json(silent=True) or {}
    username = (data.get("username") or "").strip()
    pin = str(data.get("pin") or "").strip()

    if not username:
        return jsonify({"error": "Username is required."}), 400
    if not PIN_REGEX.fullmatch(pin):
        return jsonify({"error": "PIN must be exactly 4 digits."}), 400

    try:
        sb = get_supabase()
        res = sb.table("users").select("id, username, pin_hash").ilike("username", username).limit(1).execute()
        if not res.data:
            return jsonify({"error": "Invalid username or 4-digit PIN."}), 401

        user = res.data[0]
        if not check_password_hash(user["pin_hash"], pin):
            return jsonify({"error": "Invalid username or 4-digit PIN."}), 401

        session["user_id"] = user["id"]
        session["username"] = user["username"]
        session.permanent = True

        return jsonify({
            "user": {"id": user["id"], "username": user["username"]}
        })
    except Exception as e:
        return jsonify({"error": f"Login failed: {str(e)}"}), 500


@app.route("/api/auth/logout", methods=["POST"])
def auth_logout():
    session.clear()
    return jsonify({"ok": True})


# --- Song Upload, Separation & Local File Routes ---

@app.route("/api/upload", methods=["POST"])
def upload_file():
    if "file" not in request.files:
        return jsonify({"error": "No file part in request"}), 400

    file = request.files["file"]
    if file.filename == "":
        return jsonify({"error": "No selected file"}), 400

    if not allowed_file(file.filename):
        return jsonify({"error": "Unsupported file format"}), 400

    task_id = str(uuid.uuid4())
    task_dir = get_task_dir(task_id)
    os.makedirs(task_dir, exist_ok=True)

    ext = file.filename.rsplit(".", 1)[1].lower()
    input_filepath = os.path.join(task_dir, f"original.{ext}")
    file.save(input_filepath)

    # Track task in current session so closing the page cleans it up
    session_tasks = session.get("session_tasks", [])
    session_tasks.append(task_id)
    session["session_tasks"] = session_tasks

    write_status(task_id, {
        "status": "queued",
        "progress": 5,
        "filename": file.filename,
        "error": None,
    })

    model_name = request.form.get("model", "htdemucs")
    if model_name not in {"htdemucs", "htdemucs_ft"}:
        model_name = "htdemucs"

    stems_count = request.form.get("stems", "4")
    if stems_count not in {"2", "4"}:
        stems_count = "4"

    thread = threading.Thread(
        target=run_separation,
        args=(task_id, input_filepath, file.filename, model_name, stems_count),
    )
    thread.daemon = True
    thread.start()

    return jsonify({
        "task_id": task_id,
        "status": "queued",
        "filename": file.filename,
    })


@app.route("/api/status/<task_id>", methods=["GET"])
def get_status(task_id):
    return jsonify(read_status(task_id))


@app.route("/api/result/<task_id>", methods=["GET"])
def get_result(task_id):
    status_data = read_status(task_id)
    if status_data.get("status") != "completed":
        return jsonify({"error": "Task is not completed or failed", "status": status_data.get("status")}), 400

    stems_dir = get_stems_dir(task_id)
    if not stems_dir or not os.path.exists(stems_dir):
        return jsonify({"error": "Separated stems folder not found"}), 500

    stems = {}
    for filename in sorted(os.listdir(stems_dir)):
        if filename.endswith(".wav"):
            stem_name = filename.rsplit(".", 1)[0]
            stems[stem_name] = f"/api/stems/{task_id}/{filename}"
    for filename in sorted(os.listdir(stems_dir)):
        if filename.endswith(".mp3"):
            stem_name = filename.rsplit(".", 1)[0]
            stems[stem_name] = f"/api/stems/{task_id}/{filename}"

    original_url = None
    task_dir = get_task_dir(task_id)
    if os.path.exists(task_dir):
        for filename in os.listdir(task_dir):
            if filename.startswith("original.") and not filename.endswith(".json"):
                original_url = f"/api/stems/{task_id}/{filename}?original=true"
                break

    return jsonify({
        "task_id": task_id,
        "filename": status_data.get("filename", "Unknown Track"),
        "stems": stems,
        "original": original_url,
    })


@app.route("/api/stems/<task_id>/<filename>", methods=["GET"])
def serve_stem_file(task_id, filename):
    is_original = request.args.get("original", "false").lower() == "true"
    directory = get_task_dir(task_id) if is_original else get_stems_dir(task_id)

    if not directory or not os.path.exists(os.path.join(directory, filename)):
        return jsonify({"error": "Audio file not found"}), 404

    return send_from_directory(directory, filename)


@app.route("/api/download-zip", methods=["GET"])
def download_zip():
    task_id = request.args.get("task_id")
    stems_param = request.args.get("stems", "")
    file_format = request.args.get("format", "mp3").lower()

    if file_format not in {"mp3", "wav"}:
        file_format = "mp3"

    if not task_id or not stems_param:
        return jsonify({"error": "Missing task_id or stems parameter"}), 400

    stems_to_zip = [s.strip().lower() for s in stems_param.split(",") if s.strip()]
    if not stems_to_zip:
        return jsonify({"error": "No valid stems specified"}), 400

    stems_dir = get_stems_dir(task_id)
    if not stems_dir or not os.path.exists(stems_dir):
        return jsonify({"error": "Separated stems not found for this task"}), 404

    status_data = read_status(task_id)
    original_filename = status_data.get("filename", "Unknown Track")
    song_name, _ = os.path.splitext(original_filename)
    song_name = os.path.basename(song_name)

    zip_buffer = io.BytesIO()
    try:
        with zipfile.ZipFile(zip_buffer, "w", zipfile.ZIP_DEFLATED) as zipf:
            for stem in stems_to_zip:
                actual_stem = stem
                if stem == "other" and not os.path.exists(os.path.join(stems_dir, f"other.{file_format}")):
                    if os.path.exists(os.path.join(stems_dir, f"instrumental.{file_format}")):
                        actual_stem = "instrumental"

                stem_filepath = os.path.join(stems_dir, f"{actual_stem}.{file_format}")
                if os.path.exists(stem_filepath):
                    stem_name = "others" if stem == "other" else stem
                    arcname = f"{song_name} {stem_name}.{file_format}"
                    zipf.write(stem_filepath, arcname=arcname)

        zip_buffer.seek(0)
        download_name = f"{song_name} stems.zip"
        return send_file(zip_buffer, as_attachment=True, download_name=download_name, mimetype="application/zip")
    except Exception as e:
        return jsonify({"error": f"Failed to create ZIP: {str(e)}"}), 500


@app.route("/api/mix", methods=["POST"])
def mix_audio():
    data = request.json or {}
    task_id = data.get("task_id")
    stems_list = data.get("stems", [])
    file_format = data.get("format", "mp3").lower()

    if file_format not in {"mp3", "wav"}:
        file_format = "mp3"

    if not task_id or not stems_list:
        return jsonify({"error": "Missing task_id or stems"}), 400

    stems_dir = get_stems_dir(task_id)
    if not stems_dir or not os.path.exists(stems_dir):
        return jsonify({"error": "Separated stems not found"}), 404

    input_files = []
    for stem in stems_list:
        actual_stem = stem
        if stem == "other" and not os.path.exists(os.path.join(stems_dir, f"other.{file_format}")):
            if os.path.exists(os.path.join(stems_dir, f"instrumental.{file_format}")):
                actual_stem = "instrumental"
        stem_filepath = os.path.join(stems_dir, f"{actual_stem}.{file_format}")
        if os.path.exists(stem_filepath):
            input_files.append(stem_filepath)

    if not input_files:
        return jsonify({"error": "None of the requested stems exist on disk"}), 400

    status_data = read_status(task_id)
    original_filename = status_data.get("filename", "Unknown Track")
    song_name, _ = os.path.splitext(original_filename)
    song_name = os.path.basename(song_name)

    if len(input_files) == 1:
        stem = stems_list[0] if stems_list else os.path.splitext(os.path.basename(input_files[0]))[0]
        stem_name = "others" if stem == "other" else stem
        download_name = f"{song_name} {stem_name}.{file_format}"
        return send_file(input_files[0], as_attachment=True, download_name=download_name)

    ffmpeg_bin = get_ffmpeg_path()
    output_filename = f"mix_{task_id[:8]}.{file_format}"
    output_filepath = os.path.join(get_task_dir(task_id), output_filename)

    cmd = [ffmpeg_bin]
    for filepath in input_files:
        cmd.extend(["-i", filepath])

    cmd.extend([
        "-filter_complex", f"amix=inputs={len(input_files)}:duration=first:dropout_transition=0",
        "-ac", "2",
        "-y",
        output_filepath,
    ])

    try:
        print(f"Running FFmpeg mix command: {' '.join(cmd)}")
        subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, check=True)
        download_name = f"{song_name} mix.{file_format}"
        return send_file(output_filepath, as_attachment=True, download_name=download_name)
    except subprocess.CalledProcessError as e:
        print(f"FFmpeg mixing failed: {e.stderr}")
        return jsonify({"error": f"Audio mixing failed: {e.stderr[-200:]}"}), 500
    except Exception as e:
        return jsonify({"error": f"Audio mixing exception: {str(e)}"}), 500


# --- Auto-Cleanup & Local Session History ---

@app.route("/api/cleanup/<task_id>", methods=["POST"])
def cleanup_task(task_id):
    cleanup_task_files(task_id)
    return jsonify({"ok": True})


@app.route("/api/cleanup-session", methods=["POST"])
def cleanup_session():
    session_tasks = session.get("session_tasks", [])
    for tid in session_tasks:
        cleanup_task_files(tid)
    session["session_tasks"] = []
    return jsonify({"ok": True})


@app.route("/api/history", methods=["GET"])
def get_history():
    items = []
    for tid in reversed(session.get("session_tasks", [])):
        st = read_status(tid)
        if st.get("status") == "completed":
            items.append({
                "task_id": tid,
                "filename": st.get("filename", "Unknown Track"),
                "created_at": None,
            })
    return jsonify({"history": items})


@app.route("/api/history/<task_id>", methods=["DELETE"])
def delete_history_item(task_id):
    cleanup_task_files(task_id)
    session_tasks = [t for t in session.get("session_tasks", []) if t != task_id]
    session["session_tasks"] = session_tasks
    return jsonify({"ok": True})


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
