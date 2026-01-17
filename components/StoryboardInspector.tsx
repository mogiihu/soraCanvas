
import React, { useEffect, useRef, useState } from 'react';
import { StoryboardState, VideoDuration, VideoRatio } from '../types';

interface StoryboardInspectorProps {
  item: StoryboardState;
  anchorId: string; // 绑定的分镜节点 ID
  onClose: () => void;
  onUpdatePrompt: (p: string) => void;
  onUpdateConfig: (c: Partial<StoryboardState>) => void;
  onGenerate: () => void;
  batchVideoCount: number;
  onUpdateBatchCount: (count: number) => void;
  canvasTransform: { x: number; y: number; scale: number };
}

const StoryboardInspector: React.FC<StoryboardInspectorProps> = ({
  item,
  anchorId,
  onClose,
  onUpdatePrompt,
  onUpdateConfig,
  onGenerate,
  batchVideoCount,
  onUpdateBatchCount,
  canvasTransform
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const FIXED_WIDTH = 500; // 固定宽度
  const FIXED_PROMPT_SUFFIX = "重要限制：生成2d漫画风格，使用中文配音;无字幕;无背景音乐;";
  const SIX_GRID_PROMPT_CONTENT = `基于六宫格漫画分镜制作二维动漫，严格六宫格分镜布局，全分镜无删减、顺序固定，首帧为Grid1依次到Grid6，镜头切换自然丝滑无卡顿。高饱和配色，色彩浓郁鲜亮且层次分明，人物线条细腻流畅。人物动作设计充满张力，加入抽帧效果强化动态节奏感，保证整体动态流畅连贯。
重要限制：
1.视频画面禁止出现任何字幕、文字、标题或水印；
2.视频不要有背景音乐，保持静音或仅保留环境音效；
3.Grid1作为首帧，必须是黑色镜头开场；
4.合理运用中景，远景，近景以及特写。
注意：角色可以正常说话对话，但视频画面上不要叠加显示任何字幕文字或标题。`;

  // 实时更新位置以跟随分镜节点
  useEffect(() => {
    const updatePosition = () => {
      const anchorEl = document.getElementById(anchorId);
      if (anchorEl) {
        const rect = anchorEl.getBoundingClientRect();
        const left = rect.left + rect.width / 2 - FIXED_WIDTH / 2;
        const top = rect.bottom + 12;
        setPos({ top, left });
      }
    };

    const frameId = requestAnimationFrame(updatePosition);
    window.addEventListener('resize', updatePosition);
    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', updatePosition);
    };
  }, [anchorId, canvasTransform]);

  const isGenerating = item.videos.some(v => v.status === 'generating');

  // 统一阻止冒泡的处理器
  const stopPropagation = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const handleCopyPrompt = async () => {
    const suffix = item.isSixGrid ? `\n\n${SIX_GRID_PROMPT_CONTENT}` : ` ${FIXED_PROMPT_SUFFIX}`;
    const fullPrompt = `${item.character ? item.character + ' ' : ''}${item.sora提示词}${suffix}`;
    
    try {
      await navigator.clipboard.writeText(fullPrompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('复制失败:', err);
    }
  };

  return (
    <div 
      ref={panelRef}
      className={`fixed z-[300] bg-[#161b22] border border-white/10 rounded-[1.5rem] shadow-2xl p-4 flex flex-col gap-4 transition-all duration-75 ${!pos ? 'opacity-0 scale-95' : 'opacity-100 scale-100'}`}
      style={{ 
        top: pos?.top || 0, 
        left: pos?.left || 0,
        width: FIXED_WIDTH,
        transitionProperty: 'opacity, transform',
        visibility: pos ? 'visible' : 'hidden'
      }}
      onClick={stopPropagation}
      onMouseDown={stopPropagation}
      onMouseUp={stopPropagation}
      onMouseMove={stopPropagation}
      onWheel={stopPropagation}
    >
      {/* 角色展示 */}
      {item.character && (
        <div className="flex items-center gap-3 px-1">
          <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">人物设定</span>
          <div className="flex items-center gap-1 group/char">
            <span className="px-3 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-xl text-xs font-black selectable-text">
              {item.character}
            </span>
            <button 
              onClick={(e) => { e.stopPropagation(); onUpdateConfig({ character: '' }); }}
              className="p-1 hover:bg-red-500/20 text-slate-500 hover:text-red-500 rounded-lg transition-all opacity-0 group-hover/char:opacity-100"
              title="清除人物设定"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}

      {/* 固定内容提示 (Selectable) */}
      <div className="flex flex-col gap-1.5 px-1">
        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">预设提示词 (固定)</label>
        <div className="p-3 bg-indigo-500/5 border border-indigo-500/10 rounded-xl text-[11px] font-bold text-indigo-400 italic selectable-text">
          {FIXED_PROMPT_SUFFIX}
        </div>
      </div>

      {/* 提示词编辑区 */}
      <div className="relative">
        <div className="flex items-center justify-between px-1 mb-1.5">
          <div className="flex items-center gap-3">
            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block">分镜详细提示词</label>
            <button 
              onClick={(e) => { e.stopPropagation(); handleCopyPrompt(); }}
              className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[9px] font-black transition-all ${
                copied ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-indigo-400'
              }`}
            >
              {copied ? '已复制' : '复制完整提示词'}
            </button>
          </div>
          <button 
            onClick={(e) => { e.stopPropagation(); onUpdateConfig({ isSixGrid: !item.isSixGrid }); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-black transition-all ${
              item.isSixGrid 
              ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30' 
              : 'bg-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <svg className={`w-3 h-3 transition-transform ${item.isSixGrid ? 'scale-110' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
            </svg>
            六宫格生视频
          </button>
        </div>
        <textarea 
          value={item.sora提示词} 
          onChange={(e) => onUpdatePrompt(e.target.value)}
          onMouseDown={stopPropagation} // 额外确保输入框内交互不触发父级拖拽
          className="w-full h-32 bg-[#0b0e14] border border-white/5 rounded-2xl p-4 text-sm font-medium text-slate-300 outline-none focus:border-indigo-500/50 transition-all resize-none leading-relaxed"
          placeholder="描述你想要的画面..."
        />
      </div>

      {/* 参考图缩略图 */}
      {item.selectedImage && (
        <div className="flex gap-2">
          <div className="relative group">
            <img 
              src={item.selectedImage.cosUrl || `data:${item.selectedImage.mimeType};base64,${item.selectedImage.data}`} 
              className="w-12 h-12 rounded-lg object-cover border border-white/10" 
              alt="Ref" 
            />
            <div className="absolute inset-0 bg-indigo-600/40 rounded-lg flex items-center justify-center">
              <span className="text-[10px] font-black text-white">REF</span>
            </div>
          </div>
        </div>
      )}

      {/* 底部控制栏 */}
      <div className="flex items-center justify-between gap-2 mt-2">
        <div className="flex items-center gap-1.5">
          <button className="flex items-center gap-2 px-3 py-2 bg-[#2d333b]/50 hover:bg-[#2d333b] text-slate-300 rounded-xl border border-white/5">
            <svg className="w-4 h-4 text-indigo-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <span className="text-xs font-bold">Sora 2</span>
          </button>

          <button 
            onClick={(e) => { e.stopPropagation(); onUpdateConfig({ ratio: item.ratio === 'landscape' ? 'portrait' : 'landscape' }); }}
            className="flex items-center gap-2 px-3 py-2 bg-[#2d333b]/50 hover:bg-[#2d333b] text-slate-300 rounded-xl border border-white/5 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2-2v10a2 2 0 002 2z" />
            </svg>
            <span className="text-xs font-bold">{item.ratio === 'landscape' ? '16:9' : '9:16'}</span>
          </button>

          <button 
            onClick={(e) => { e.stopPropagation(); onUpdateConfig({ duration: item.duration === '10s' ? '15s' : '10s' }); }}
            className="flex items-center gap-2 px-3 py-2 bg-[#2d333b]/50 hover:bg-[#2d333b] text-slate-300 rounded-xl border border-white/5 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span className="text-xs font-bold">{item.duration}</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="px-2 text-[10px] font-black text-slate-500 uppercase">{batchVideoCount}x</div>
          <button 
            onClick={(e) => { e.stopPropagation(); onGenerate(); onClose(); }} 
            disabled={isGenerating} 
            className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-full font-black text-xs transition-all active:scale-95 disabled:opacity-50 shadow-lg shadow-indigo-600/20"
          >
            生成视频
          </button>
        </div>
      </div>
    </div>
  );
};

export default StoryboardInspector;
