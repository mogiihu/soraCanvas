
import { VideoDuration, VideoRatio } from '../types';

export class VideoService {
  // 免费 API 端点
  private static FREE_GENERATE_ENDPOINT = "https://sora.mineai.app/api/generate";
  private static FREE_TASK_STATUS_ENDPOINT = "https://sora.mineai.app/api/task";
  private static FREE_COMPLETE_ENDPOINT = "https://sora.mineai.app/api/video/complete";
  private static FREE_UPLOAD_ENDPOINT = "https://sora.mineai.app/api/upload-to-cos";

  // 付费 API 端点
  private static PAID_BASE_URL = "https://api.dyuapi.com/v1/videos";

  static async uploadImageToCos(base64Data: string, mimeType: string, token: string): Promise<string> {
    const byteCharacters = atob(base64Data);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    const blob = new Blob([byteArray], { type: mimeType });
    const file = new File([blob], "image_upload.png", { type: mimeType });

    const formData = new FormData();
    formData.append('image', file);

    const response = await fetch(this.FREE_UPLOAD_ENDPOINT, {
      method: 'POST',
      referrer: "https://sora2.mineai.app/",
      headers: { 
        'Authorization': token.trim(),
      },
      body: formData
    });

    if (!response.ok) throw new Error(`上传失败: ${response.status}`);
    const result = await response.json();
    if (result.success !== true || !result.url) throw new Error(result.error || '上传失败');
    return result.url as string;
  }

  static async generateVideo(
    prompt: string, 
    token: string,
    duration: VideoDuration,
    ratio: VideoRatio,
    image?: { cosUrl?: string }, 
    onProgress?: (progress: number) => void,
    isPaid: boolean = false,
    signal?: AbortSignal
  ): Promise<string> {
    const cleanToken = token.trim();
    const cleanDuration = duration.replace('s', '');

    if (isPaid) {
      // --- 付费 API 逻辑 (DYUAPI) ---
      const modelName = duration === '15s' 
        ? `sora2-${ratio}-15s` 
        : `sora2-${ratio}`;

      const payload: any = {
        prompt: prompt,
        model: modelName
      };
      if (image?.cosUrl) {
        payload.image_url = image.cosUrl;
      }

      const response = await fetch(this.PAID_BASE_URL, {
        method: 'POST',
        referrer: "https://sora2.mineai.app/",
        headers: {
          'Authorization': cleanToken.startsWith('Bearer') ? cleanToken : `Bearer ${cleanToken}`,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify(payload),
        signal
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error?.message || errData.message || `请求失败: ${response.status}`);
      }

      const initialResult = await response.json();
      const taskId = initialResult.id;
      if (!taskId) throw new Error("未能获取任务ID");

      // 轮询状态
      let attempts = 0;
      while (attempts < 180) {
        if (signal?.aborted) throw new Error("AbortError");
        await new Promise(resolve => setTimeout(resolve, 8000));
        
        const statusResp = await fetch(`${this.PAID_BASE_URL}/${taskId}`, {
          referrer: "https://sora2.mineai.app/",
          headers: { 
            'Authorization': cleanToken.startsWith('Bearer') ? cleanToken : `Bearer ${cleanToken}`,
            'Accept': 'application/json',
          },
          signal
        });

        if (!statusResp.ok) {
          attempts++;
          continue;
        }

        const statusResult = await statusResp.json();
        if (onProgress && statusResult.progress !== undefined) {
          onProgress(statusResult.progress);
        }

        if (statusResult.status === "completed" && statusResult.video_url) {
          return statusResult.video_url;
        } else if (statusResult.status === "failed") {
          throw new Error(statusResult.error?.message || "生成失败");
        }
        attempts++;
      }
      throw new Error("生成超时");

    } else {
      // --- 免费 API 逻辑 ---
      let messageContent: any;
      if (image?.cosUrl) {
        messageContent = [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: image.cosUrl } }
        ];
      } else {
        messageContent = prompt;
      }

      let modelName = "";
      if (ratio === 'landscape') {
        modelName = duration === '15s' ? "sora_video2-landscape-15s|[free]" : "sora_video2-landscape|[free]";
      } else {
        modelName = duration === '15s' ? "sora_video2-portrait-15s|[free]" : "sora_video2-portrait|[free]";
      }

      const payload = {
        messages: [{ role: "user", content: messageContent }],
        model: modelName,
        stream: false
      };

      const response = await fetch(this.FREE_GENERATE_ENDPOINT, {
        method: 'POST',
        referrer: "https://sora2.mineai.app/",
        headers: {
          'Authorization': cleanToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal
      });

      if (!response.ok) {
        const errorJson = await response.json().catch(() => ({}));
        const message = errorJson.message || errorJson.error || `请求失败: ${response.status}`;
        const error = new Error(message);
        (error as any).isConcurrent = errorJson.error === "CONCURRENT_LIMIT_EXCEEDED";
        throw error;
      }
      
      const result = await response.json();
      const taskId = result.taskId;

      let attempts = 0;
      while (attempts < 180) {
        if (signal?.aborted) throw new Error("AbortError");
        await new Promise(resolve => setTimeout(resolve, 8000));
        const statusResponse = await fetch(`${this.FREE_TASK_STATUS_ENDPOINT}/${taskId}`, {
          referrer: "https://sora2.mineai.app/",
          headers: { 
            'Authorization': cleanToken, 
            'Accept': 'application/json',
            'Referer': 'https://sora2.mineai.app/'
          },
          signal
        });

        if (!statusResponse.ok) {
          attempts++;
          continue;
        }

        const statusResult = await statusResponse.json();
        if (statusResult.progress !== undefined && onProgress) {
          onProgress(statusResult.progress);
        }

        if (statusResult.status === "completed" || statusResult.video_url) {
          let url = statusResult.video_url;
          if (url && !url.startsWith('http')) {
            url = url.startsWith('//') ? `https:${url}` : `https://${url}`;
          }

          fetch(this.FREE_COMPLETE_ENDPOINT, {
            method: 'POST',
            referrer: "https://sora2.mineai.app/",
            headers: { 
              'Authorization': cleanToken, 
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              taskId, videoUrl: url, prompt, imageUrl: image?.cosUrl,
              modelName, size: ratio === 'landscape' ? "1920x1080" : "1080x1920",
              seconds: cleanDuration
            }),
            signal: AbortSignal.timeout(5000)
          }).catch(() => {});

          return url;
        } else if (statusResult.status === "failed") {
          throw new Error(statusResult.errorMessage || "生成失败");
        }
        attempts++;
      }
      throw new Error("生成超时");
    }
  }
}
