
import React from 'react';
import { StoryboardState } from '../types';
import VideoCard from './VideoCard';

interface StoryboardSectionProps {
  item: StoryboardState;
  index: number;
  onSelect: (e: React.MouseEvent) => void;
  onToggleSelect: (e: React.MouseEvent) => void;
  onRetryVideo: (vIdx: number) => void;
  onStopVideo: (vIdx: number) => void;
  onGenerate: (e: React.MouseEvent) => void;
  batchCount: number;
  onUpdateBatchCount: (count: number) => void;
  onDelete: () => void;
}

const StoryboardSection: React.FC<StoryboardSectionProps> = ({
  item,
  onSelect,
  onToggleSelect,
  onRetryVideo,
  onStopVideo,
  onGenerate,
  batchCount,
  onUpdateBatchCount,
  onDelete
}) => {
  const isGenerating = item.videos.some(v => v.status === 'generating');
  const nodeId = `storyboard-node-${item.分镜序号}`;
  const isLinked = !!item.selectedImage;
  const isSelected = !!item.isSelected;

  return (
    <div 
      id={nodeId}
      onClick={onSelect}
      className={`flex flex-col bg-[#161b22] border-2 rounded-[2.5rem] transition-all duration-300 shadow-2xl relative group w-[340px] cursor-pointer ${
        isSelected ? 'border-indigo-500 ring-4 ring-indigo-500/20' : 'border-white/5 hover:border-indigo-500/50'
      }`}
    >
      {/* 多选勾选框 */}
      <div 
        onClick={(e) => { e.stopPropagation(); onToggleSelect(e); }}
        className={`absolute -top-3 -left-3 w-8 h-8 rounded-full border-2 flex items-center justify-center transition-all z-40 backdrop-blur-md shadow-lg ${
          isSelected ? 'bg-indigo-600 border-indigo-400 text-white' : 'bg-[#161b22]/80 border-white/10 text-transparent hover:border-indigo-500 hover:text-indigo-500/50'
        }`}
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={4} d="M5 13l4 4L19 7" />
        </svg>
      </div>

      {/* 删除按钮 */}
      <button 
        onClick={(e) => { e.stopPropagation(); onDelete(); }}
        className="absolute -top-3 -right-3 w-8 h-8 bg-red-500/20 hover:bg-red-500 text-red-500 hover:text-white rounded-full flex items-center justify-center backdrop-blur-md border border-red-500/20 shadow-lg opacity-0 group-hover:opacity-100 transition-all z-30"
        title="删除分镜"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>

      {/* 连线锚点 (Left Side Port) - 仅在已绑定时显示 */}
      {isLinked && (
        <div 
          id={`sb-anchor-${item.分镜序号}`} 
          className="absolute top-1/2 -left-[1px] w-2 h-2 bg-indigo-500 rounded-full -translate-y-1/2 shadow-[0_0_15px_rgba(79,70,229,0.8)] z-20"
        ></div>
      )}

      {/* Content wrapper with overflow-hidden for internal aesthetics */}
      <div className="w-full h-full rounded-[2.4rem] overflow-hidden flex flex-col">
        {/* 顶部标题栏 */}
        <div className="flex items-center justify-between p-5 bg-transparent border-b border-white/5">
          <div className="flex items-center gap-3">
             <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-base font-black transition-all duration-500 ${isGenerating ? 'bg-indigo-600 text-white animate-pulse shadow-lg shadow-indigo-600/20' : 'bg-slate-800 text-slate-400'}`}>
                {item.分镜序号}
             </div>
             <div className="flex flex-col">
               <span className="text-[9px] font-black text-slate-500 uppercase tracking-[0.1em]">分镜节点</span>
               <div className="flex items-center gap-2">
                 <span className="text-xs font-bold text-slate-300">#{item.分镜序号}</span>
                 <span className={`px-1.5 py-0.5 rounded text-[8px] font-black uppercase ${item.duration === '15s' ? 'bg-indigo-500/20 text-indigo-400 border border-indigo-500/30' : 'bg-slate-800 text-slate-500 border border-white/5'}`}>
                   {item.duration}
                 </span>
               </div>
             </div>
          </div>

          {/* 顶部操作区 */}
          <div className="flex items-center gap-3" onClick={e => e.stopPropagation()}>
            <div className="flex bg-[#0b0e14] p-0.5 rounded-lg border border-white/5">
               <button 
                  onClick={() => onUpdateBatchCount(1)}
                  className={`px-2 py-1 rounded-md text-[9px] font-black transition-all ${item.videos.length === 1 ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-300'}`}
               >1x</button>
               <button 
                  onClick={() => onUpdateBatchCount(2)}
                  className={`px-2 py-1 rounded-md text-[9px] font-black transition-all ${item.videos.length === 2 ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-300'}`}
               >2x</button>
            </div>

            <button 
              onClick={onGenerate}
              disabled={isGenerating}
              className={`p-3.5 rounded-xl transition-all ${isGenerating ? 'bg-slate-800 text-slate-600' : 'bg-indigo-600/20 text-indigo-400 hover:bg-indigo-600 hover:text-white shadow-lg shadow-indigo-600/10 active:scale-90'}`}
              title="制作视频"
            >
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </button>
          </div>
        </div>

        {/* 视频渲染区 */}
        <div className="p-5 space-y-4">
          <div className="grid gap-3 grid-cols-1">
             {item.videos.map((v, i) => (
               <VideoCard key={v.id} video={v} index={i} onRetry={() => onRetryVideo(i)} onStop={() => onStopVideo(i)} />
             ))}
          </div>
        </div>
        
        {/* 状态装饰条 */}
        <div className={`h-1 w-full transition-all duration-500 ${isGenerating ? 'bg-indigo-600' : 'bg-transparent group-hover:bg-indigo-500/20'}`}></div>
      </div>
    </div>
  );
};

export default StoryboardSection;
