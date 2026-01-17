
export interface StoryboardItem {
  分镜序号: number;
  sora提示词: string;
  分镜1?: string;
  分镜2?: string;
  分镜3?: string;
}

export type VideoDuration = '10s' | '15s';
export type VideoRatio = 'landscape' | 'portrait';

export interface VideoConfig {
  duration: VideoDuration;
  ratio: VideoRatio;
}

export interface GeneratedVideo {
  url: string;
  id: string;
  status: 'pending' | 'generating' | 'completed' | 'failed';
  progress?: number;
  error?: string;
}

export interface SelectedImage {
  data: string; // base64 string for AI service
  mimeType: string;
  cosUrl?: string; // URL from the external COS service
  uploadStatus?: 'idle' | 'uploading' | 'completed' | 'failed';
}

export interface GlobalAsset extends SelectedImage {
  id: string;
  range: string;
  x?: number;
  y?: number;
}

export interface StoryboardState extends StoryboardItem {
  videos: GeneratedVideo[];
  duration: VideoDuration;
  ratio: VideoRatio;
  selectedImage?: SelectedImage;
  character?: string; // Character name from table
  isSixGrid?: boolean; // 新增：是否开启六宫格生视频模式
  isSelected?: boolean; // 新增：分镜节点是否被选中
}

export enum GenerationStep {
  IDLE = 'IDLE',
  PARSING = 'PARSING',
  GENERATING = 'GENERATING',
  COMPLETED = 'COMPLETED',
  ERROR = 'ERROR'
}
