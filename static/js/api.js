/**
 * StemSplit Frontend API client
 * Communicates with the Flask + Supabase backend endpoints
 */

export const Api = {
    async getMe() {
        const response = await fetch("/api/auth/me", { credentials: "same-origin" });
        if (!response.ok) {
            return { authenticated: false, user: null };
        }
        return await response.json();
    },

    async login(username, pin) {
        const response = await fetch("/api/auth/login", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, pin })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(data.error || "Login failed");
        }
        return data;
    },

    async register(username, pin) {
        const response = await fetch("/api/auth/register", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, pin })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(data.error || "Registration failed");
        }
        return data;
    },

    async logout() {
        await fetch("/api/auth/logout", {
            method: "POST",
            credentials: "same-origin"
        });
    },

    async getHistory() {
        const response = await fetch("/api/history", { credentials: "same-origin" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(data.error || "Failed to load history");
        }
        return data.history || [];
    },

    async deleteHistoryItem(taskId) {
        const response = await fetch(`/api/history/${taskId}`, {
            method: "DELETE",
            credentials: "same-origin"
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(data.error || "Failed to delete track");
        }
        return data;
    },

    /**
     * Uploads an audio/video file with progress tracking
     * @param {File} file
     * @param {string} model
     * @param {string} stems
     * @param {Function} onProgress - callback receiving percentage (0-100)
     * @returns {Promise<Object>}
     */
    uploadFile(file, model, stems, onProgress) {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            const formData = new FormData();
            formData.append("file", file);
            formData.append("model", model);
            formData.append("stems", stems);

            xhr.withCredentials = true;

            // Track upload progress
            xhr.upload.addEventListener("progress", (event) => {
                if (event.lengthComputable) {
                    const percentComplete = Math.round((event.loaded / event.total) * 100);
                    // Map 0-100% upload progress to 0-15% of the overall separation task UI
                    const mappedProgress = Math.round(percentComplete * 0.15);
                    onProgress(mappedProgress);
                }
            });

            xhr.addEventListener("load", () => {
                if (xhr.status >= 200 && xhr.status < 300) {
                    try {
                        const response = JSON.parse(xhr.responseText);
                        resolve(response);
                    } catch (e) {
                        reject(new Error("Invalid server response"));
                    }
                } else {
                    let errMsg = "Upload failed";
                    try {
                        const response = JSON.parse(xhr.responseText);
                        errMsg = response.error || errMsg;
                    } catch (e) {}
                    reject(new Error(errMsg));
                }
            });

            xhr.addEventListener("error", () => {
                reject(new Error("Network connection error"));
            });

            xhr.addEventListener("abort", () => {
                reject(new Error("Upload aborted"));
            });

            xhr.open("POST", "/api/upload");
            xhr.send(formData);
        });
    },

    /**
     * Polls the backend status for a given task ID
     * @param {string} taskId
     * @returns {Promise<Object>}
     */
    async getTaskStatus(taskId) {
        const response = await fetch(`/api/status/${taskId}`, { credentials: "same-origin" });
        if (!response.ok) {
            throw new Error(`Failed to fetch status: ${response.statusText}`);
        }
        return await response.json();
    },

    /**
     * Fetches metadata and URLs of separated stems
     * @param {string} taskId
     * @returns {Promise<Object>}
     */
    async getTaskResults(taskId) {
        const response = await fetch(`/api/result/${taskId}`, { credentials: "same-origin" });
        if (!response.ok) {
            throw new Error(`Failed to fetch results: ${response.statusText}`);
        }
        return await response.json();
    },

    /**
     * Initiates mixing of selected stems on the server and returns a Blob URL
     * @param {string} taskId
     * @param {string[]} stems - array of stem names to mix (e.g. ['vocals', 'drums'])
     * @param {string} format
     * @returns {Promise<Blob>}
     */
    async mixStems(taskId, stems, format) {
        const response = await fetch("/api/mix", {
            method: "POST",
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                task_id: taskId,
                stems: stems,
                format: format
            })
        });

        if (!response.ok) {
            let errorText = "Mixing failed";
            try {
                const errJson = await response.json();
                errorText = errJson.error || errorText;
            } catch (e) {}
            throw new Error(errorText);
        }

        return await response.blob();
    },

    /**
     * Returns the direct URL for downloading a zip of selected stems
     * @param {string} taskId
     * @param {string[]} stems
     * @param {string} format
     * @returns {string}
     */
    getZipDownloadUrl(taskId, stems, format) {
        return `/api/download-zip?task_id=${taskId}&stems=${encodeURIComponent(stems.join(","))}&format=${format}`;
    }
};
