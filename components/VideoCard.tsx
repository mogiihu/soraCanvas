
import React from 'react';
import { GeneratedVideo } from '../types';

interface VideoCardProps {
  video: GeneratedVideo;
  index: number;
  onRetry?: () => void;
  onStop?: () => void;
}

const VideoCard: React.FC<VideoCardProps> = ({ video, index, onRetry, onStop }) => {
  const isCompleted = video.status === 'completed';

  return (
    <div 
      className={`relative rounded-[1.5rem] overflow-hidden border border-white/5 aspect-video flex items-center justify-center group shadow-xl transition-all duration-300 hover:border-white/10 ${
        isCompleted ? 'bg-black' : 'bg-[#0d1117]'
      }`}
      style={{
        transform: 'translateZ(0)',
        willChange: 'transform'
      }}
    >
      <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
        <span className="bg-[#161b22]/90 backdrop-blur-md border border-white/10 text-[9px] font-black px-2.5 py-1 rounded-lg shadow-lg text-slate-300 tracking-tight">
          镜头 {index + 1}
        </span>
      </div>

      {video.status === 'completed' ? (
        <video 
          key={video.url}
          controls 
          playsInline
          preload="auto"
          className="absolute inset-0 w-full h-full object-cover block bg-black"
          style={{ 
            transform: 'translateZ(0)', 
            WebkitTransform: 'translateZ(0)',
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
            willChange: 'transform, opacity'
          }}
        >
          {video.url && <source src={video.url} type="video/mp4" />}
        </video>
      ) : video.status === 'failed' ? (
        <div className="p-4 text-center flex flex-col items-center justify-center h-full w-full bg-red-500/5 backdrop-blur-sm animate-in fade-in duration-300 overflow-y-auto custom-scrollbar">
          <div className="flex flex-col items-center gap-2 text-red-500 mb-2 w-full">
            <svg className="w-6 h-6 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span className="text-[10px] font-black uppercase tracking-widest">渲染失败</span>
          </div>
          {video.error && (
            <p className="text-[10px] text-red-400/80 font-medium mb-3 line-clamp-2 px-2" title={video.error}>
              {video.error}
            </p>
          )}
          <button 
            onClick={(e) => { e.stopPropagation(); onRetry?.(); }}
            className="px-5 py-2 bg-red-600 hover:bg-red-500 text-white text-[10px] font-black rounded-xl shadow-lg shadow-red-600/20 transition-all active:scale-95"
          >
            重试
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-center w-full px-8 relative">
          {video.status === 'generating' ? (
            <div className="w-full flex flex-col items-center">
              <div className="relative mb-4">
                <div className="w-10 h-10 border-[4px] border-indigo-600 border-t-transparent rounded-full animate-spin shadow-lg shadow-indigo-600/10"></div>
                <button 
                  onClick={(e) => { e.stopPropagation(); onStop?.(); }}
                  className="absolute inset-0 flex items-center justify-center bg-indigo-600/0 hover:bg-red-500 rounded-full transition-all group/stop opacity-0 hover:opacity-100"
                  title="停止生成"
                >
                  <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
              <div className="w-full max-w-[140px]">
                <div className="flex justify-between items-center mb-2 px-1">
                  <span className="text-[9px] font-black text-indigo-400 uppercase tracking-widest">渲染进度</span>
                  <span className="text-[10px] font-black text-indigo-400">{video.progress || 0}%</span>
                </div>
                <div className="w-full h-1.5 bg-[#161b22] rounded-full overflow-hidden p-0">
                  <div 
                    className="h-full bg-indigo-600 rounded-full transition-all duration-700 shadow-[0_0_10px_rgba(79,70,229,0.5)]"
                    style={{ width: `${video.progress || 0}%` }}
                  ></div>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center opacity-20 group-hover:opacity-40 transition-opacity duration-500">
              <div className="w-10 h-10 border-2 border-dashed border-slate-700 rounded-2xl mb-3 flex items-center justify-center bg-slate-800/20">
                 <div className="w-2.5 h-2.5 bg-slate-600 rounded-full"></div>
              </div>
              <p className="text-[10px] text-slate-500 font-black uppercase tracking-[0.2em]">待渲染</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default VideoCard;
