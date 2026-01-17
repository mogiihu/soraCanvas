
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { StoryboardState, GlobalAsset, GeneratedVideo } from './types.ts';
import { VideoService } from './services/videoService.ts';
import StoryboardSection from './components/StoryboardSection.tsx';
import StoryboardInspector from './components/StoryboardInspector.tsx';
import * as XLSX from 'xlsx';

const FREE_TOKEN_KEY = 'SORA_FREE_TOKEN';
const PAID_TOKEN_KEY = 'SORA_PAID_TOKEN';
const GLOBAL_ASSETS_KEY = 'SORA_GLOBAL_ASSETS';
const STORYBOARDS_KEY = 'SORA_STORYBOARDS';
const TRANSFORM_KEY = 'SORA_CANVAS_TRANSFORM';

const FIXED_PROMPT_SUFFIX = "重要限制：生成2d漫画风格，使用中文配音;无字幕;无背景音乐;";
const SIX_GRID_PROMPT_CONTENT = `基于六宫格漫画分镜制作二维动漫，严格六宫格分镜布局，全分镜无删减、顺序固定，首帧为Grid1依次到Grid6，镜头切换自然丝滑无卡顿。高饱和配色，色彩浓郁鲜亮且层次分明，人物线条细腻流畅。人物动作设计充满张力，加入抽帧效果强化动态节奏感，保证整体动态流畅连贯。
重要限制：
1.视频画面禁止出现任何字幕、文字、标题或水印；
2.视频不要有背景音乐，保持静音或仅保留环境音效；
3.Grid1作为首帧，必须是黑色镜头开场；
4.合理运用中景，远景，近景以及特写。
注意：角色可以正常说话对话，但视频画面上不要叠加显示任何字幕文字或标题。`;

const DEFAULT_FREE = "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOjUyNDUsInVzZXJuYW1lIjoibW9naWkiLCJyb2xlIjoidXNlciIsImlhdCI6MTc2ODM3MDI3MywiZXhwIjoxNzY4OTc1MDczfQ.22Pr41Z7pKosCk-KTj5U0M332TJ2GQA6evC-iDnqgUU";

const safeSave = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    if (e instanceof DOMException && (e.code === 22 || e.code === 1014 || e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED')) {
      console.warn(`LocalStorage 额度已满，无法保存 key: ${key}。`);
    } else {
      console.error('LocalStorage 写入错误:', e);
    }
  }
};

const parseDurationValue = (val: any): number => {
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const num = parseFloat(val.replace(/[^\d.]/g, ''));
    return isNaN(num) ? 0 : num;
  }
  return 0;
};

const playNotificationSound = (type: 'success' | 'failure') => {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;
    
    if (type === 'success') {
      const playTone = (freq: number, vol: number, decay: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(vol, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + decay);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + decay);
      };
      playTone(880, 0.4, 0.6); 
      playTone(1760, 0.2, 0.3);
    } else {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.linearRampToValueAtTime(110, now + 0.2);
      gain.gain.setValueAtTime(0.4, now);
      gain.gain.linearRampToValueAtTime(0.01, now + 0.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.4);
    }
    setTimeout(() => {
      if (ctx.state !== 'closed') ctx.close().catch(() => {});
    }, 1000);
  } catch (e) {
    console.error('播放提示音失败', e);
  }
};

const App: React.FC = () => {
  const [tokens, setTokens] = useState({
    free: localStorage.getItem(FREE_TOKEN_KEY) || DEFAULT_FREE,
    paid: localStorage.getItem(PAID_TOKEN_KEY) || ""
  });

  const [storyboards, setStoryboards] = useState<StoryboardState[]>(() => {
    const saved = localStorage.getItem(STORYBOARDS_KEY);
    return saved ? JSON.parse(saved) : [];
  });

  const [transform, setTransform] = useState(() => {
    const saved = localStorage.getItem(TRANSFORM_KEY);
    return saved ? JSON.parse(saved) : { x: -200, y: -250, scale: 0.65 };
  });

  const [globalAssets, setGlobalAssets] = useState<(GlobalAsset & { selectedList: number[] })[]>(() => {
    const saved = localStorage.getItem(GLOBAL_ASSETS_KEY);
    const assets = saved ? JSON.parse(saved) : [];
    return assets.map((a: any) => ({ 
      ...a, 
      selectedList: a.selectedList || [],
      x: a.x ?? 100,
      y: a.y ?? 100
    }));
  });

  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [showTokens, setShowTokens] = useState({ free: false, paid: false }); 
  const [activeTab, setActiveTab] = useState<'input' | 'preview'>(() => {
     const savedSb = localStorage.getItem(STORYBOARDS_KEY);
     return (savedSb && JSON.parse(savedSb).length > 0) ? 'preview' : 'input';
  });
  const [batchVideoCount, setBatchVideoCount] = useState<number>(1);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawPreviewData, setRawPreviewData] = useState<any[]>([]);
  const [isPaidApi, setIsPaidApi] = useState(true);
  const [zoomedAssetUrl, setZoomedAssetUrl] = useState<string | null>(null);
  
  const [activeAssetId, setActiveAssetId] = useState<string | null>(null);
  const [activeEditingId, setActiveEditingId] = useState<number | null>(null);
  const [lineCoords, setLineCoords] = useState<{from: {x:number, y:number}, to: {x:number, y:number}, assetId: string, sbIdx: number}[]>([]);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });

  const [isAssetPopupOpen, setIsAssetPopupOpen] = useState(false);
  const [isUrlInputVisible, setIsUrlInputVisible] = useState(false);
  const [tempUrl, setTempUrl] = useState('');

  const [isPanning, setIsPanning] = useState(false);
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [draggingAssetId, setDraggingAssetId] = useState<string | null>(null);
  
  const canvasRef = useRef<HTMLDivElement>(null);
  const lastMousePos = useRef({ x: 0, y: 0 });
  const batchFileRef = useRef<HTMLInputElement>(null);
  const assetPopupRef = useRef<HTMLDivElement>(null);
  const hasMovedCanvas = useRef(false);

  // 用于追踪取消操作
  const abortControllers = useRef<Map<string, AbortController>>(new Map());

  // 持久化存储
  useEffect(() => {
    safeSave(FREE_TOKEN_KEY, tokens.free);
    safeSave(PAID_TOKEN_KEY, tokens.paid);
  }, [tokens]);

  useEffect(() => {
    const cleanedAssets = globalAssets.map(asset => {
      if (asset.cosUrl && asset.data) {
        return { ...asset, data: '' };
      }
      return asset;
    });
    safeSave(GLOBAL_ASSETS_KEY, JSON.stringify(cleanedAssets));
  }, [globalAssets]);

  useEffect(() => {
    const cleanedStoryboards = storyboards.map(sb => {
      if (sb.selectedImage && sb.selectedImage.cosUrl && sb.selectedImage.data) {
        return { ...sb, selectedImage: { ...sb.selectedImage, data: '' } };
      }
      return sb;
    });
    safeSave(STORYBOARDS_KEY, JSON.stringify(cleanedStoryboards));
  }, [storyboards]);

  useEffect(() => {
    safeSave(TRANSFORM_KEY, JSON.stringify(transform));
  }, [transform]);

  useEffect(() => {
    if (activeTab === 'input') {
      setActiveEditingId(null);
    }
  }, [activeTab]);

  const handleGlobalMouseMove = useCallback((e: MouseEvent) => {
    setMousePos({ x: e.clientX, y: e.clientY });
  }, []);

  useEffect(() => {
    window.addEventListener('mousemove', handleGlobalMouseMove);
    return () => window.removeEventListener('mousemove', handleGlobalMouseMove);
  }, [handleGlobalMouseMove]);

  useEffect(() => {
    const handleGlobalWheel = (e: WheelEvent) => {
      if (e.ctrlKey) e.preventDefault(); 
    };
    window.addEventListener('wheel', handleGlobalWheel, { passive: false });
    return () => window.removeEventListener('wheel', handleGlobalWheel);
  }, []);

  const updateLines = useCallback(() => {
    if (globalAssets.length === 0 || activeTab !== 'preview') {
      if (lineCoords.length > 0) setLineCoords([]);
      return;
    }

    const newCoords: any[] = [];
    globalAssets.forEach(asset => {
      storyboards.forEach(sb => {
        if (sb.selectedImage) {
          const isMatch = (sb.selectedImage.cosUrl && sb.selectedImage.cosUrl === asset.cosUrl) || 
                          (sb.selectedImage.data && sb.selectedImage.data === asset.data);
          
          if (isMatch) {
            const assetAnchorEl = document.getElementById(`asset-anchor-${asset.id}`);
            const sbAnchorEl = document.getElementById(`sb-anchor-${sb.分镜序号}`);
            if (!assetAnchorEl || !sbAnchorEl) return;
            const assetRect = assetAnchorEl.getBoundingClientRect();
            const sbRect = sbAnchorEl.getBoundingClientRect();
            newCoords.push({
              from: { x: assetRect.left + assetRect.width / 2, y: assetRect.top + assetRect.height / 2 }, 
              to: { x: sbRect.left + sbRect.width / 2, y: sbRect.top + sbRect.height / 2 },
              assetId: asset.id,
              sbIdx: sb.分镜序号
            });
          }
        }
      });
    });
    setLineCoords(newCoords);
  }, [globalAssets, storyboards, activeTab]);

  useEffect(() => {
    if (activeTab === 'preview') {
      updateLines();
    }
  }, [activeTab, transform, globalAssets, storyboards, updateLines]);

  useEffect(() => {
    window.addEventListener('resize', updateLines);
    return () => window.removeEventListener('resize', updateLines);
  }, [updateLines]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => { 
      if (e.code === 'Space' && !['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) {
        setIsSpacePressed(true);
        e.preventDefault();
      } 
    };
    const handleKeyUp = (e: KeyboardEvent) => { if (e.code === 'Space') setIsSpacePressed(false); };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey) {
      const zoomFactor = 1.1;
      const zoom = e.deltaY > 0 ? 1 / zoomFactor : zoomFactor;
      const newScale = Math.min(Math.max(transform.scale * zoom, 0.15), 3.0);
      if (canvasRef.current) {
        const rect = canvasRef.current.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;
        const dx = (mouseX / transform.scale) * (zoom - 1) * transform.scale;
        const dy = (mouseY / transform.scale) * (zoom - 1) * transform.scale;
        setTransform(prev => ({ scale: newScale, x: prev.x - dx, y: prev.y - dy }));
      }
    } else if (!isSpacePressed) {
      setTransform(prev => ({ ...prev, y: Math.min(Math.max(prev.y - e.deltaY, -5000), 5000) }));
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    hasMovedCanvas.current = false;
    if (isSpacePressed || e.button === 1) {
      setIsPanning(true);
      lastMousePos.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isPanning) {
      const dx = e.clientX - lastMousePos.current.x;
      const dy = e.clientY - lastMousePos.current.y;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) hasMovedCanvas.current = true;
      setTransform(prev => ({ 
        ...prev, 
        x: Math.min(Math.max(prev.x + dx, -5000), 5000),
        y: Math.min(Math.max(prev.y + dy, -5000), 5000)
      }));
      lastMousePos.current = { x: e.clientX, y: e.clientY };
    } else if (draggingAssetId) {
      const dx = (e.clientX - lastMousePos.current.x) / transform.scale;
      const dy = (e.clientY - lastMousePos.current.y) / transform.scale;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) hasMovedCanvas.current = true;
      setGlobalAssets(prev => prev.map(a => a.id === draggingAssetId ? { ...a, x: (a.x || 0) + dx, y: (a.y || 0) + dy } : a));
      lastMousePos.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleMouseUp = () => {
    setIsPanning(false);
    setDraggingAssetId(null);
  };

  const updateNodeBatchCount = (id: number, count: number) => {
    setStoryboards(prev => prev.map(sb => {
      if (sb.分镜序号 !== id) return sb;
      const currentVideos = [...sb.videos];
      if (currentVideos.length < count) {
        const diff = count - currentVideos.length;
        const newSlots: GeneratedVideo[] = Array.from({ length: diff }, (_, i) => ({
          id: `v-${sb.分镜序号}-${currentVideos.length + i}`, 
          url: '', status: 'pending', progress: 0
        }));
        return { ...sb, videos: [...currentVideos, ...newSlots] };
      } else if (currentVideos.length > count) {
        return { ...sb, videos: currentVideos.slice(0, count) };
      }
      return sb;
    }));
  };

  const handleDeleteStoryboard = useCallback((id: number) => {
    setStoryboards(prev => prev.filter(sb => sb.分镜序号 !== id));
    if (activeEditingId === id) setActiveEditingId(null);
  }, [activeEditingId]);

  const handleGlobalBatchCountChange = (count: number) => {
    setBatchVideoCount(count);
    setStoryboards(prev => prev.map(sb => {
      const currentVideos = [...sb.videos];
      if (currentVideos.length < count) {
        const diff = count - currentVideos.length;
        const newSlots: GeneratedVideo[] = Array.from({ length: diff }, (_, i) => ({
          id: `v-${sb.分镜序号}-${currentVideos.length + i}`, 
          url: '', status: 'pending', progress: 0
        }));
        return { ...sb, videos: [...currentVideos, ...newSlots] };
      } else if (currentVideos.length > count) {
        return { ...sb, videos: currentVideos.slice(0, count) };
      }
      return sb;
    }));
  };

  const toggleSelectStoryboard = (id: number) => {
    setStoryboards(prev => prev.map(sb => 
      sb.分镜序号 === id ? { ...sb, isSelected: !sb.isSelected } : sb
    ));
  };

  const handleSelectAll = (select: boolean) => {
    setStoryboards(prev => prev.map(sb => ({ ...sb, isSelected: select })));
  };

  const processImport = () => {
    const items: StoryboardState[] = groupedData.map((row, index) => {
      const id = isNaN(Number(row.分镜)) ? index + 1 : Number(row.分镜);
      return {
        分镜序号: id,
        sora提示词: row.提示词 || "",
        分镜1: row.提示词,
        character: row.人物 || "",
        duration: row.时长 > 10 ? '15s' : '10s', 
        ratio: 'landscape',
        isSelected: false,
        videos: Array.from({ length: batchVideoCount }, (_, vIdx) => ({
          id: `v-${id}-${vIdx}`, url: '', status: 'pending', progress: 0
        }))
      };
    });
    setStoryboards(items);
    setActiveTab('preview');
    setTransform({ x: -180, y: -220, scale: 0.65 });
  };

  const groupedData = useMemo(() => {
    const mergedMap = new Map<string, any>();
    let lastSno: any = null;
    rawPreviewData.forEach((row) => {
      const sno = row['分镜'] || row['场号'] || row['序号'] || row['分镜序号'] || lastSno;
      if (sno === null || sno === undefined) return;
      lastSno = sno;
      const snoStr = String(sno);
      
      const char = row['人物'] || row['角色'] || row['人物名称'] || "";
      const dur = parseDurationValue(row['时长'] || 0);

      if (mergedMap.has(snoStr)) {
        const existing = mergedMap.get(snoStr);
        existing.提示词 += '\n' + (row['提示词'] || row['内容'] || "");
        existing.时长 += dur;
        if (!existing.人物 && char) existing.人物 = char;
      } else {
        mergedMap.set(snoStr, { 
          分镜: sno, 
          提示词: row['提示词'] || row['内容'] || "", 
          时长: dur,
          人物: char
        });
      }
    });
    return Array.from(mergedMap.values());
  }, [rawPreviewData]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    const reader = new FileReader();
    reader.onload = (evt) => {
      const bstr = evt.target?.result;
      const wb = XLSX.read(bstr, { type: 'binary' });
      const wsname = wb.SheetNames[0];
      const ws = wb.Sheets[wsname];
      const data = XLSX.utils.sheet_to_json(ws);
      setRawPreviewData(data);
    };
    reader.readAsBinaryString(file);
  };

  const handleAddNewGlobalAsset = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    // 生成一个临时的 ID 用于展示上传状态
    const assetId = `素材-${Date.now()}`;
    
    // 1. 先添加到列表中，显示为“上传中”
    const tempAsset = { 
      id: assetId, 
      data: '', 
      mimeType: file.type, 
      uploadStatus: 'uploading' as const, 
      range: '', 
      selectedList: [],
      x: 100,
      y: globalAssets.length * 400 + 100 
    };
    setGlobalAssets(prev => [...prev, tempAsset]);

    const reader = new FileReader();
    reader.onload = async (event) => {
      const base64 = (event.target?.result as string).split(',')[1];
      try {
        const url = await VideoService.uploadImageToCos(base64, file.type, tokens.free);
        // 2. 上传成功：更新状态并补全数据
        setGlobalAssets(prev => prev.map(a => 
          a.id === assetId ? { ...a, cosUrl: url, uploadStatus: 'completed', data: '' } : a
        ));
      } catch (err) {
        // 3. 上传失败：标记失败，不显示图片
        setGlobalAssets(prev => prev.map(a => 
          a.id === assetId ? { ...a, uploadStatus: 'failed', data: '' } : a
        ));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddAssetByUrl = () => {
    if (!tempUrl.trim()) return;
    const urls = tempUrl.split('\n').map(u => u.trim()).filter(u => u.length > 0);
    
    const newAssets = urls.map((url, index) => {
      const assetId = `外部-${Date.now()}-${index}`;
      return { 
        id: assetId, 
        data: '', 
        mimeType: 'image/jpeg', 
        cosUrl: url, 
        uploadStatus: 'completed' as const, 
        range: '', 
        selectedList: [],
        x: 100,
        y: (globalAssets.length + index) * 400 + 100
      };
    });

    setGlobalAssets(prev => [...prev, ...newAssets]);
    setTempUrl('');
    setIsUrlInputVisible(false);
  };

  const handleDeleteAsset = (id: string) => {
    if (activeAssetId === id) setActiveAssetId(null);
    const assetToDelete = globalAssets.find(a => a.id === id);
    setGlobalAssets(prev => prev.filter(a => a.id !== id));
    setStoryboards(prev => prev.map(sb => {
      if (sb.selectedImage && assetToDelete) {
         const isMatch = (sb.selectedImage.cosUrl && sb.selectedImage.cosUrl === assetToDelete.cosUrl) || 
                         (sb.selectedImage.data && sb.selectedImage.data === assetToDelete.data);
         if (isMatch) return { ...sb, selectedImage: undefined };
      }
      return sb;
    }));
  };

  const toggleLink = useCallback((assetId: string, sbNum: number) => {
    const asset = globalAssets.find(a => a.id === assetId);
    if (!asset) return;
    setStoryboards(prev => prev.map(sb => {
      if (sb.分镜序号 !== sbNum) return sb;
      const isAlreadyLinked = sb.selectedImage && (
        (sb.selectedImage.cosUrl && sb.selectedImage.cosUrl === asset.cosUrl) || 
        (sb.selectedImage.data && sb.selectedImage.data === asset.data)
      );
      return { 
        ...sb, 
        selectedImage: isAlreadyLinked ? undefined : { 
          data: asset.data, 
          mimeType: asset.mimeType, 
          cosUrl: asset.cosUrl, 
          uploadStatus: asset.uploadStatus 
        } 
      };
    }));
  }, [globalAssets]);

  const handleGenerate = async (targetId: number) => {
    const sb = storyboards.find(s => s.分镜序号 === targetId);
    if (!sb) return;

    const token = isPaidApi ? tokens.paid : tokens.free;
    const suffix = sb.isSixGrid ? `\n\n${SIX_GRID_PROMPT_CONTENT}` : ` ${FIXED_PROMPT_SUFFIX}`;
    const finalPrompt = `${sb.character ? sb.character + ' ' : ''}${sb.sora提示词}${suffix}`;

    setStoryboards(prev => prev.map(s => 
      s.分镜序号 === targetId ? { ...s, videos: s.videos.map(v => ({ ...v, status: 'generating', progress: 0 })) } : s
    ));

    const generatePromises = sb.videos.map(async (v, vIdx) => {
      const controller = new AbortController();
      const videoKey = `${targetId}-${vIdx}`;
      abortControllers.current.set(videoKey, controller);

      try {
        const url = await VideoService.generateVideo(finalPrompt, token, sb.duration, sb.ratio, sb.selectedImage, (progress) => {
          setStoryboards(p => p.map(s => {
            if (s.分镜序号 !== targetId) return s;
            const updatedVideos = [...s.videos];
            if (updatedVideos[vIdx]) updatedVideos[vIdx] = { ...updatedVideos[vIdx], progress };
            return { ...s, videos: updatedVideos };
          }));
        }, isPaidApi, controller.signal);

        setStoryboards(p => p.map(s => {
          if (s.分镜序号 !== targetId) return s;
          const updatedVideos = [...s.videos];
          if (updatedVideos[vIdx]) updatedVideos[vIdx] = { ...updatedVideos[vIdx], status: 'completed', url, progress: 100 };
          return { ...s, videos: updatedVideos };
        }));
        playNotificationSound('success');
      } catch (err: any) {
        if (err.name === 'AbortError' || err.message === 'AbortError') {
          setStoryboards(p => p.map(s => {
            if (s.分镜序号 !== targetId) return s;
            const updatedVideos = [...s.videos];
            if (updatedVideos[vIdx]) updatedVideos[vIdx] = { ...updatedVideos[vIdx], status: 'pending', progress: 0 };
            return { ...s, videos: updatedVideos };
          }));
        } else {
          setStoryboards(p => p.map(s => {
            if (s.分镜序号 !== targetId) return s;
            const updatedVideos = [...s.videos];
            if (updatedVideos[vIdx]) updatedVideos[vIdx] = { ...updatedVideos[vIdx], status: 'failed', error: err.message };
            return { ...s, videos: updatedVideos };
          }));
          playNotificationSound('failure');
        }
      } finally {
        abortControllers.current.delete(videoKey);
      }
    });
    await Promise.all(generatePromises);
  };

  const handleRetryVideo = (targetId: number, vIdx: number) => {
    const sb = storyboards.find(s => s.分镜序号 === targetId);
    if (!sb) return;

    const token = isPaidApi ? tokens.paid : tokens.free;
    const suffix = sb.isSixGrid ? `\n\n${SIX_GRID_PROMPT_CONTENT}` : ` ${FIXED_PROMPT_SUFFIX}`;
    const finalPrompt = `${sb.character ? sb.character + ' ' : ''}${sb.sora提示词}${suffix}`;

    const controller = new AbortController();
    const videoKey = `${targetId}-${vIdx}`;
    abortControllers.current.set(videoKey, controller);

    setStoryboards(p => p.map(s => {
      if (s.分镜序号 !== targetId) return s;
      const updatedVideos = [...s.videos];
      if (updatedVideos[vIdx]) updatedVideos[vIdx] = { ...updatedVideos[vIdx], status: 'generating', progress: 0 };
      return { ...s, videos: updatedVideos };
    }));

    VideoService.generateVideo(finalPrompt, token, sb.duration, sb.ratio, sb.selectedImage, (progress) => {
      setStoryboards(p => p.map(s => {
        if (s.分镜序号 !== targetId) return s;
        const updatedVideos = [...s.videos];
        if (updatedVideos[vIdx]) updatedVideos[vIdx] = { ...updatedVideos[vIdx], progress };
        return { ...s, videos: updatedVideos };
      }));
    }, isPaidApi, controller.signal).then(url => {
      setStoryboards(p => p.map(s => {
        if (s.分镜序号 !== targetId) return s;
        const updatedVideos = [...s.videos];
        if (updatedVideos[vIdx]) updatedVideos[vIdx] = { ...updatedVideos[vIdx], status: 'completed', url, progress: 100 };
        return { ...s, videos: updatedVideos };
      }));
      playNotificationSound('success');
    }).catch(err => {
      if (err.name === 'AbortError' || err.message === 'AbortError') {
        setStoryboards(p => p.map(s => {
          if (s.分镜序号 !== targetId) return s;
          const updatedVideos = [...s.videos];
          if (updatedVideos[vIdx]) updatedVideos[vIdx] = { ...updatedVideos[vIdx], status: 'pending', progress: 0 };
          return { ...s, videos: updatedVideos };
        }));
      } else {
        setStoryboards(p => p.map(s => {
          if (s.分镜序号 !== targetId) return s;
          const updatedVideos = [...s.videos];
          if (updatedVideos[vIdx]) updatedVideos[vIdx] = { ...updatedVideos[vIdx], status: 'failed', error: err.message };
          return { ...s, videos: updatedVideos };
        }));
        playNotificationSound('failure');
      }
    }).finally(() => {
      abortControllers.current.delete(videoKey);
    });
  };

  const handleStopVideo = (targetId: number, vIdx: number) => {
    const videoKey = `${targetId}-${vIdx}`;
    const controller = abortControllers.current.get(videoKey);
    if (controller) {
      controller.abort();
    } else {
      setStoryboards(p => p.map(s => {
        if (s.分镜序号 !== targetId) return s;
        const updatedVideos = [...s.videos];
        if (updatedVideos[vIdx]) updatedVideos[vIdx] = { ...updatedVideos[vIdx], status: 'pending', progress: 0 };
        return { ...s, videos: updatedVideos };
      }));
    }
  };

  const handleBatchToggle = async () => {
    const ids = storyboards.map(s => s.分镜序号);
    for (const id of ids) {
      handleGenerate(id);
    }
  };

  const handleBatchGenerateTen = async () => {
    const pendingIds = storyboards
      .filter(sb => sb.videos.some(v => v.status === 'pending' || v.status === 'failed'))
      .slice(0, 10)
      .map(sb => sb.分镜序号);
    pendingIds.forEach(id => handleGenerate(id));
  };

  const handleBatchGenerateSelected = async () => {
    const selectedIds = storyboards
      .filter(sb => sb.isSelected)
      .map(sb => sb.分镜序号);
    
    if (selectedIds.length === 0) {
      alert("请先勾选需要生成的分镜节点");
      return;
    }
    selectedIds.forEach(id => handleGenerate(id));
  };

  const saveTokens = () => setIsConfigModalOpen(false);

  const EyeIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
  );

  const EyeOffIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.52 13.52 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>
  );

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (assetPopupRef.current && !assetPopupRef.current.contains(event.target as Node)) setIsAssetPopupOpen(false);
    };
    if (isAssetPopupOpen) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isAssetPopupOpen]);

  const selectedCount = storyboards.filter(s => s.isSelected).length;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0e14] text-slate-100 overflow-hidden">
      {zoomedAssetUrl && (
        <div className="fixed inset-0 z-[400] bg-black/90 backdrop-blur-xl flex items-center justify-center p-8 cursor-zoom-out" onClick={() => setZoomedAssetUrl(null)}>
          <img src={zoomedAssetUrl} className="max-w-full max-h-full object-contain rounded-2xl shadow-2xl" alt="Preview" />
        </div>
      )}

      {activeEditingId !== null && storyboards.find(s => s.分镜序号 === activeEditingId) && (
        <StoryboardInspector 
          item={storyboards.find(s => s.分镜序号 === activeEditingId)!}
          anchorId={`storyboard-node-${activeEditingId}`}
          onClose={() => setActiveEditingId(null)}
          onUpdatePrompt={(p) => { 
            setStoryboards(prev => prev.map(s => s.分镜序号 === activeEditingId ? { ...s, sora提示词: p } : s));
          }}
          onUpdateConfig={(c) => { 
            setStoryboards(prev => prev.map(s => s.分镜序号 === activeEditingId ? { ...s, ...c } : s));
          }}
          onGenerate={() => handleGenerate(activeEditingId!)}
          batchVideoCount={storyboards.find(s => s.分镜序号 === activeEditingId)!.videos.length}
          onUpdateBatchCount={(count) => updateNodeBatchCount(activeEditingId!, count)}
          canvasTransform={transform}
        />
      )}
      
      <header className="h-16 shrink-0 bg-[#161b22]/80 backdrop-blur-md border-b border-white/5 flex items-center justify-between px-8 z-[110]">
        <div className="flex items-center gap-8">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center shadow-lg">
              <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
            </div>
            <h1 className="text-lg font-black tracking-tighter">SORA<span className="text-indigo-400">CANVAS</span></h1>
          </div>
          <nav className="flex bg-[#0b0e14] p-1 rounded-xl border border-white/5">
            <button onClick={() => setActiveTab('input')} className={`px-4 py-1.5 text-xs font-black rounded-lg transition-all ${activeTab === 'input' ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:text-slate-300'}`}>脚本导入</button>
            <button onClick={() => setActiveTab('preview')} className={`px-4 py-1.5 text-xs font-black rounded-lg transition-all ${activeTab === 'preview' ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:text-slate-300'}`}>分镜画布</button>
          </nav>
        </div>
        
        <div className="flex items-center gap-3">
           {activeTab === 'preview' && (
             <div className="flex items-center bg-[#0b0e14] p-1 rounded-xl border border-white/10 mr-4">
               <button onClick={() => handleSelectAll(true)} className="px-3 py-1.5 text-[10px] font-black text-slate-400 hover:text-white transition-colors">全选</button>
               <div className="w-px h-3 bg-white/10 mx-1"></div>
               <button onClick={() => handleSelectAll(false)} className="px-3 py-1.5 text-[10px] font-black text-slate-400 hover:text-white transition-colors">取消全选</button>
             </div>
           )}
           <div className="flex items-center bg-[#0b0e14] p-1 rounded-xl border border-white/10 overflow-hidden">
              <button onClick={() => setIsPaidApi(false)} className={`px-4 py-1.5 rounded-lg text-[10px] font-black transition-all ${!isPaidApi ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-300'}`}>免费版</button>
              <button onClick={() => setIsPaidApi(true)} className={`px-4 py-1.5 rounded-lg text-[10px] font-black transition-all ${isPaidApi ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-300'}`}>大洋芋</button>
           </div>
           <button onClick={() => setIsConfigModalOpen(true)} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-xl text-xs font-black transition-all">令牌配置</button>
        </div>
      </header>

      <main className="flex-1 flex overflow-hidden">
        {activeTab === 'input' ? (
          <div className="flex-1 overflow-y-auto flex flex-col items-center p-12 bg-[#0b0e14]">
             <div className="w-full max-w-5xl bg-[#161b22] rounded-[3rem] p-12 shadow-2xl border border-white/5 flex flex-col gap-8">
                <div className="text-center">
                  <h2 className="text-3xl font-black mb-2 tracking-tight">导入分镜脚本</h2>
                  <p className="text-slate-500 font-bold text-sm">上传 Excel 脚本，解析场景并自动构建可视化画布</p>
                </div>

                {!selectedFile ? (
                   <label className="flex flex-col items-center justify-center py-20 border-2 border-dashed border-white/10 bg-white/5 rounded-3xl cursor-pointer hover:border-indigo-500 hover:bg-indigo-500/5 transition-all group">
                      <input type="file" onChange={handleFileChange} accept=".xlsx,.xls" className="hidden" />
                      <div className="w-16 h-16 bg-slate-800 rounded-2xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                        <svg className="w-8 h-8 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                      </div>
                      <span className="text-sm font-bold text-slate-400">点击选择 Excel 文件</span>
                   </label>
                ) : (
                   <div className="space-y-6 flex flex-col h-[600px]">
                      <div className="p-6 bg-indigo-500/10 rounded-2xl border border-indigo-500/20 flex items-center justify-between shrink-0">
                         <div className="flex items-center gap-4">
                            <div className="w-12 h-12 bg-indigo-500 rounded-xl flex items-center justify-center">
                              <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                            </div>
                            <div>
                               <p className="font-black text-xl text-white selectable-text">{selectedFile.name}</p>
                               <p className="text-sm text-slate-500 font-bold">检测到 {groupedData.length} 个分镜节点</p>
                            </div>
                         </div>
                         <button onClick={() => { setSelectedFile(null); setRawPreviewData([]); }} className="px-4 py-2 text-xs font-black text-red-400 hover:bg-red-400/10 rounded-xl transition-all">更换文件</button>
                      </div>

                      <div className="flex-1 bg-black/40 rounded-3xl border border-white/5 overflow-hidden flex flex-col">
                         <div className="p-4 bg-white/5 border-b border-white/5 flex items-center justify-between">
                            <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">脚本数据预览</span>
                            <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">PREVIEW MODE</span>
                         </div>
                         <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
                            {groupedData.length > 0 ? (
                               groupedData.map((row, idx) => (
                                  <div key={idx} className="p-4 bg-[#1c2128] border border-white/5 rounded-2xl flex gap-6 hover:border-indigo-500/30 transition-all group/item">
                                     <div className="w-12 h-12 bg-slate-800 rounded-xl flex items-center justify-center shrink-0 font-black text-indigo-400 group-hover/item:bg-indigo-600 group-hover/item:text-white transition-all">
                                        {row.分镜}
                                     </div>
                                     <div className="flex-1 space-y-2">
                                        <div className="flex items-center gap-3">
                                           <span className="px-2 py-0.5 bg-indigo-500/10 text-indigo-400 rounded-md text-[10px] font-black border border-indigo-500/20">
                                              时长: {row.时长}s
                                           </span>
                                           {row.人物 && (
                                              <span className="px-2 py-0.5 bg-emerald-500/10 text-emerald-400 rounded-md text-[10px] font-black border border-emerald-500/20 selectable-text">
                                                 人物: {row.人物}
                                              </span>
                                           )}
                                           <span className="text-xs font-bold text-slate-500">场景片段 #{idx + 1}</span>
                                        </div>
                                        <p className="text-sm text-slate-300 leading-relaxed font-medium line-clamp-3 selectable-text">
                                           {row.提示词}
                                        </p>
                                     </div>
                                  </div>
                               ))
                            ) : (
                               <div className="h-full flex flex-col items-center justify-center opacity-20">
                                  <svg className="w-12 h-12 mb-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2-2v12a2 2 0 002 2z" /></svg>
                                  <span className="text-xs font-black uppercase tracking-widest">暂无解析数据</span>
                               </div>
                            )}
                         </div>
                      </div>

                      <button onClick={processImport} className="w-full py-6 bg-indigo-600 hover:bg-indigo-500 text-white font-black rounded-[2rem] shadow-xl shadow-indigo-600/20 transition-all active:scale-95 text-2xl flex items-center justify-center gap-4">
                        <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                        构建画布工作区
                      </button>
                   </div>
                )}
             </div>
          </div>
        ) : (
          <div 
            className={`flex-1 relative overflow-hidden select-none outline-none bg-[#0b0e14] ${isPanning ? 'cursor-grabbing' : (activeAssetId ? 'cursor-crosshair' : 'cursor-default')}`}
            onWheel={handleWheel}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            tabIndex={0}
            onClick={() => { 
              if (!hasMovedCanvas.current && !draggingAssetId) { 
                setActiveEditingId(null); 
                // 仅在非参考图绑定模式下点击空白处才重置
                if (!activeAssetId) {
                  setActiveAssetId(null); 
                }
              } 
            }}
          >
          <svg className="fixed inset-0 pointer-events-none z-[0]" style={{ overflow: 'visible' }}>
                {lineCoords.map((line, i) => (
                  <path key={i} d={`M ${line.from.x} ${line.from.y} C ${(line.from.x + line.to.x)/2} ${line.from.y}, ${(line.from.x + line.to.x)/2} ${line.to.y}, ${line.to.x} ${line.to.y}`} stroke="#4f46e5" strokeWidth="2" fill="none" strokeLinecap="round" className="drop-shadow-[0_0_12px_rgba(79,70,229,0.6)]" />
                ))}
              </svg>
            <div className="absolute inset-0 pointer-events-none" style={{ backgroundImage: 'radial-gradient(#2d333b 1px, transparent 1px)', backgroundSize: `${40 * transform.scale}px ${40 * transform.scale}px`, backgroundPosition: `${transform.x}px ${transform.y}px` }}></div>
            <div ref={canvasRef} className="absolute top-0 left-0 origin-top-left p-[500px] w-max h-max" style={{ transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})` }}>
              {/* 仅渲染上传完成的资产到画布上 */}
              {globalAssets.filter(a => a.uploadStatus === 'completed').map(asset => {
                const url = asset.data ? `data:${asset.mimeType};base64,${asset.data}` : asset.cosUrl;
                const isActive = activeAssetId === asset.id;
                return (
                  <div key={asset.id} className={`absolute z-[90] w-[340px] bg-[#161b22] border-2 rounded-[2.5rem] shadow-2xl cursor-move group ${isActive ? 'border-indigo-500 ring-8 ring-indigo-500/10' : 'border-white/5 hover:border-white/10'}`} style={{ left: (asset.x || 0) + 500, top: (asset.y || 0) + 500 }} onMouseDown={(e) => { e.stopPropagation(); setDraggingAssetId(asset.id); lastMousePos.current = { x: e.clientX, y: e.clientY }; }}>
                    <div className="w-full h-full rounded-[2.4rem] overflow-hidden">
                      <div className="w-full h-auto bg-black/40 flex items-center justify-center min-h-[100px]">
                        <img src={url} className="w-full h-auto object-contain block pointer-events-none" />
                      </div>
                      <div className="p-4 bg-transparent border-t border-white/5 flex items-center justify-between pointer-events-none">
                         <div className="flex flex-col">
                            <span className="text-[9px] font-black text-slate-500 uppercase tracking-widest">全局素材资产</span>
                            <span className="text-xs font-bold text-slate-300 truncate w-40">{asset.id}</span>
                         </div>
                         {isActive && (
                            <div className="flex items-center gap-2 animate-pulse">
                               <div className="w-1.5 h-1.5 bg-indigo-500 rounded-full"></div>
                               <span className="text-[10px] font-black text-indigo-400">正在绑定...</span>
                            </div>
                         )}
                      </div>
                    </div>
                    <button id={`asset-anchor-${asset.id}`} onMouseDown={e => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); setActiveAssetId(isActive ? null : asset.id); }} className={`absolute top-1/2 right-[-18px] w-9 h-9 rounded-full -translate-y-1/2 flex items-center justify-center shadow-2xl transition-all z-20 border-2 border-[#161b22] ${isActive ? 'bg-indigo-600 text-white scale-110 shadow-[0_0_20px_rgba(79,70,229,0.8)]' : 'bg-[#161b22]/90 backdrop-blur-md text-indigo-400 hover:scale-110 shadow-[0_0_15px_rgba(79,70,229,0.4)]'}`}><svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={4} d="M12 6v6m0 0v6m0-6h6m-6 0H6" /></svg></button>
                  </div>
                );
              })}

              <div className="grid grid-cols-3 gap-x-12 gap-y-20">
                {storyboards.map((item, idx) => (
                  <StoryboardSection 
                    key={`${item.分镜序号}`} 
                    index={idx} 
                    item={item} 
                    batchCount={item.videos.length} 
                    onUpdateBatchCount={(count) => updateNodeBatchCount(item.分镜序号, count)} 
                    onGenerate={(e) => { e.stopPropagation(); handleGenerate(item.分镜序号); }} 
                    onSelect={(e) => { if (activeAssetId) { e.stopPropagation(); toggleLink(activeAssetId, item.分镜序号); } else { e.stopPropagation(); setActiveEditingId(prev => prev === item.分镜序号 ? null : item.分镜序号); } }} 
                    onToggleSelect={(e) => { toggleSelectStoryboard(item.分镜序号); }}
                    onRetryVideo={(vIdx) => handleRetryVideo(item.分镜序号, vIdx)}
                    onStopVideo={(vIdx) => handleStopVideo(item.分镜序号, vIdx)}
                    onDelete={() => handleDeleteStoryboard(item.分镜序号)}
                  />
                ))}
              </div>
            </div>

            {activeAssetId && <div className="absolute top-20 left-1/2 -translate-x-1/2 px-8 py-4 bg-indigo-600 rounded-full text-white text-sm font-black shadow-2xl animate-bounce z-[200] border-2 border-white/20">正在多选绑定模式：点击多个「分镜节点」完成绑定。再次点击资产按钮以结束。</div>}

            <div className="fixed left-6 top-1/2 -translate-y-1/2 py-8 px-4 bg-[#161b22]/95 backdrop-blur-2xl rounded-full border border-white/10 flex flex-col items-center gap-6 shadow-[0_20px_50px_rgba(0,0,0,0.5)] z-[150]">
               <div className="flex flex-col items-center gap-2">
                  <div className="flex flex-col bg-[#0b0e14] p-1 rounded-2xl border border-white/5 gap-1">
                    <button onClick={() => handleGlobalBatchCountChange(1)} className={`w-9 h-9 flex items-center justify-center rounded-xl text-[10px] font-black transition-all ${batchVideoCount === 1 ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-300'}`}>1x</button>
                    <button onClick={() => handleGlobalBatchCountChange(2)} className={`w-9 h-9 flex items-center justify-center rounded-xl text-[10px] font-black transition-all ${batchVideoCount === 2 ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-300'}`}>2x</button>
                  </div>
                  <span className="text-[8px] font-black text-slate-500 uppercase tracking-tighter">全局倍率</span>
               </div>
               <div className="w-10 h-px bg-white/10"></div>
               <div className="relative">
                  <button onClick={() => setIsAssetPopupOpen(!isAssetPopupOpen)} className={`flex flex-col items-center gap-1.5 p-3 rounded-2xl transition-all font-black text-[9px] uppercase tracking-tighter ${isAssetPopupOpen ? 'bg-indigo-600 text-white shadow-[0_0_20px_rgba(79,70,229,0.4)]' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}><svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>素材</button>
                  {isAssetPopupOpen && (
                    <div ref={assetPopupRef} className="absolute left-full top-0 ml-4 w-80 bg-[#161b22] rounded-[2rem] border border-white/10 shadow-[0_25px_60px_rgba(0,0,0,0.8)] p-6 z-[1000] animate-in fade-in slide-in-from-left-4 duration-300">
                      <div className="flex items-center justify-between mb-6">
                        <h3 className="text-xs font-black text-slate-400 uppercase tracking-[0.2em]">角色与素材资产</h3>
                        <div className="flex gap-2">
                          <button onClick={() => setIsUrlInputVisible(!isUrlInputVisible)} className={`p-2 rounded-lg transition-all ${isUrlInputVisible ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.826L10.242 9.172a4 4 0 015.656 0l4 4a4 4 0 01-5.656 5.656l-1.102 1.101" /></svg></button>
                          <button onClick={() => batchFileRef.current?.click()} className="p-2 bg-indigo-600 hover:bg-indigo-500 rounded-lg shadow-lg transition-all"><svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg></button>
                        </div>
                      </div>
                      {isUrlInputVisible && (
                        <div className="mb-6 p-4 bg-[#1c2128] rounded-2xl border border-white/5 animate-in slide-in-from-top-2 duration-200">
                          <div className="flex flex-col gap-3">
                            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">图片链接</label>
                            <textarea value={tempUrl} onChange={(e) => setTempUrl(e.target.value)} placeholder="粘贴 https:// 地址，每行一个..." className="w-full h-24 bg-[#0b0e14] border border-white/10 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-indigo-500/50 resize-none leading-relaxed" />
                            <button onClick={handleAddAssetByUrl} className="w-full py-2 bg-indigo-600 text-white rounded-xl text-xs font-black shadow-lg">批量添加</button>
                          </div>
                        </div>
                      )}
                      <div className="max-h-64 overflow-y-auto space-y-3 pr-1 custom-scrollbar">
                        {globalAssets.length === 0 ? (
                          <div className="flex flex-col items-center justify-center h-32 opacity-30 text-center"><p className="text-[10px] font-black uppercase tracking-widest">暂无素材</p></div>
                        ) : (
                          globalAssets.map(asset => {
                            const linkedSbs = storyboards.filter(sb => sb.selectedImage && ((sb.selectedImage.cosUrl && sb.selectedImage.cosUrl === asset.cosUrl) || (sb.selectedImage.data && sb.selectedImage.data === asset.data))).map(sb => sb.分镜序号);
                            
                            // 渲染上传失败或上传中的状态
                            const isUploading = asset.uploadStatus === 'uploading';
                            const isFailed = asset.uploadStatus === 'failed';
                            const url = (asset.data ? `data:${asset.mimeType};base64,${asset.data}` : asset.cosUrl) || '';

                            return (
                              <div key={asset.id} className={`p-2 bg-[#0b0e14] rounded-xl border flex flex-col gap-2 hover:border-indigo-500/20 transition-all group/asset ${isFailed ? 'border-red-500/30 bg-red-500/5' : 'border-white/5'}`}>
                                <div className="flex items-center gap-3 w-full">
                                  {/* 上传成功才显示预览图 */}
                                  {!isFailed ? (
                                    <div className="w-10 h-10 rounded-lg object-cover bg-slate-800 shrink-0 relative overflow-hidden">
                                      {isUploading ? (
                                        <div className="absolute inset-0 flex items-center justify-center bg-indigo-600/20">
                                          <div className="w-4 h-4 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
                                        </div>
                                      ) : (
                                        <img src={url} className="w-full h-full object-cover" />
                                      )}
                                    </div>
                                  ) : (
                                    /* 上传失败显示错误图标 */
                                    <div className="w-10 h-10 rounded-lg bg-red-500/20 flex items-center justify-center shrink-0">
                                      <svg className="w-5 h-5 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                      </svg>
                                    </div>
                                  )}

                                  <div className="flex-1 min-w-0">
                                    <p className={`text-[10px] font-bold truncate ${isFailed ? 'text-red-400' : 'text-slate-400'}`}>
                                      {isUploading ? '正在上传资产...' : isFailed ? '上传失败，请删除重试' : asset.id}
                                    </p>
                                  </div>

                                  <button onClick={() => handleDeleteAsset(asset.id)} className="p-1.5 text-red-500 opacity-0 group-hover/asset:opacity-100 hover:bg-red-500/10 rounded-lg">
                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" />
                                    </svg>
                                  </button>
                                </div>
                                {!isUploading && !isFailed && linkedSbs.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1 pl-1">
                                    {linkedSbs.map(num => <span key={num} className="px-1.5 py-0.5 bg-indigo-600/20 text-indigo-400 border border-indigo-600/30 rounded text-[9px] font-black">#{num}</span>)}
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                  <input type="file" ref={batchFileRef} onChange={handleAddNewGlobalAsset} accept="image/*" className="hidden" />
               </div>
               <div className="w-10 h-px bg-white/10"></div>
               <div className="flex flex-col items-center gap-4">
                  <button 
                    onClick={handleBatchGenerateSelected} 
                    className={`w-12 h-12 rounded-2xl border border-white/5 shadow-lg active:scale-95 transition-all flex flex-col items-center justify-center relative ${selectedCount > 0 ? 'bg-indigo-600/20 text-indigo-400 border-indigo-500/30' : 'bg-slate-800 text-slate-500 opacity-50'}`}
                    title="批量生成已勾选的分镜"
                  >
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                    </svg>
                    {selectedCount > 0 && <span className="absolute -top-1 -right-1 w-5 h-5 bg-indigo-600 text-white rounded-full text-[10px] flex items-center justify-center font-black animate-in zoom-in">{selectedCount}</span>}
                  </button>
                  <button onClick={handleBatchGenerateTen} className="w-12 h-12 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-2xl border border-white/5 shadow-lg active:scale-95 transition-all flex flex-col items-center justify-center"><span className="text-[8px] font-black tracking-tighter">批量10</span></button>
                  <button onClick={handleBatchToggle} className="w-12 h-12 bg-indigo-600 text-white rounded-2xl shadow-[0_0_20px_rgba(79,70,229,0.4)] active:scale-95 transition-all hover:bg-indigo-500 flex flex-col items-center justify-center"><svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" /></svg></button>
               </div>
            </div>

            <div className="fixed left-6 bottom-6 flex items-center gap-3 px-4 py-3 bg-[#161b22]/95 backdrop-blur-xl rounded-full border border-white/10 shadow-2xl z-[150]">
               <button onClick={() => setTransform(prev => ({ ...prev, scale: Math.max(prev.scale - 0.1, 0.15) }))} className="w-9 h-9 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center transition-all hover:bg-indigo-600 hover:text-white"><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M20 12H4" /></svg></button>
               <div className="flex items-center min-w-[50px] justify-center"><span className="text-[11px] font-black text-slate-300 tabular-nums">{Math.round(transform.scale * 100)}%</span></div>
               <button onClick={() => setTransform(prev => ({ ...prev, scale: Math.min(prev.scale + 0.1, 3.0) }))} className="w-9 h-9 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center transition-all hover:bg-indigo-600 hover:text-white"><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M12 4v16m8-8H4" /></svg></button>
            </div>
          </div>
        )}
      </main>

      {isConfigModalOpen && (
        <div className="fixed inset-0 z-[500] flex items-center justify-center p-6 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#161b22] w-full max-w-lg rounded-[2.5rem] border border-white/5 p-10">
             <div className="flex items-center justify-between mb-8">
                <h3 className="text-xl font-black">API 令牌配置</h3>
                <button onClick={() => setIsConfigModalOpen(false)} className="text-slate-400 hover:text-white"><svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" /></svg></button>
             </div>
             <div className="space-y-6">
                <div className="space-y-2">
                   <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">免费版令牌</label>
                   <div className="relative group/input">
                      <input type={showTokens.free ? "text" : "password"} value={tokens.free} onChange={(e) => setTokens({...tokens, free: e.target.value})} className="w-full px-5 py-4 bg-[#0d1117] border border-white/5 rounded-2xl text-xs text-indigo-400 outline-none focus:border-indigo-500/30 transition-all pr-12" />
                      <button onClick={() => setShowTokens(prev => ({ ...prev, free: !prev.free }))} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-indigo-400 transition-colors">{showTokens.free ? <EyeOffIcon /> : <EyeIcon />}</button>
                   </div>
                </div>
                <div className="space-y-2">
                   <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">大洋芋令牌</label>
                   <div className="relative group/input">
                      <input type={showTokens.paid ? "text" : "password"} value={tokens.paid} onChange={(e) => setTokens({...tokens, paid: e.target.value})} className="w-full px-5 py-4 bg-[#0d1117] border border-white/5 rounded-2xl text-xs text-emerald-400 outline-none focus:border-emerald-500/30 transition-all pr-12" />
                      <button onClick={() => setShowTokens(prev => ({ ...prev, paid: !prev.paid }))} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-emerald-400 transition-colors">{showTokens.paid ? <EyeOffIcon /> : <EyeIcon />}</button>
                   </div>
                </div>
                <div className="pt-4"><button onClick={saveTokens} className="w-full py-4 bg-indigo-600 text-white font-black rounded-2xl shadow-xl shadow-indigo-600/20 active:scale-95 transition-all">保存配置</button></div>
             </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
