// web/src/assets.ts
// 统一通过 Vite 静态导入全部生产级水墨贴图、8 套透明序列帧图集与 14 句国风吟诵配音

import bgBattleScrollUrl from '../../assets/main_bundle/textures/bg/bg_battle_scroll.webp';
import bgHomeCampUrl from '../../assets/main_bundle/textures/bg/bg_home_camp.webp';
import bgXuanPaperUrl from '../../assets/main_bundle/textures/bg/bg_xuan_paper_tile.webp';
import tileFrameT1Url from '../../assets/main_bundle/textures/ui/tile_frame_t1.webp';
import tileFrameT2Url from '../../assets/main_bundle/textures/ui/tile_frame_t2.webp';
import tileFrameT3Url from '../../assets/main_bundle/textures/ui/tile_frame_t3.webp';
import tileFrameHighlightUrl from '../../assets/main_bundle/textures/ui/tile_frame_highlight.webp';
import uiInkstoneBenchUrl from '../../assets/main_bundle/textures/ui/ui_inkstone_bench.webp';
import uiInkPoolBtnUrl from '../../assets/main_bundle/textures/ui/ui_ink_pool_btn.webp';
import uiOmniInkDropUrl from '../../assets/main_bundle/textures/ui/ui_omni_ink_drop.webp';
import uiCommanderSealAllyUrl from '../../assets/main_bundle/textures/ui/ui_commander_seal_ally.webp';
import uiCommanderSealEnemyUrl from '../../assets/main_bundle/textures/ui/ui_commander_seal_enemy.webp';
import propBronzePaperweightUrl from '../../assets/main_bundle/textures/ui/prop_bronze_paperweight.webp';
import stampVictoryUrl from '../../assets/main_bundle/textures/ui/stamp_victory.webp';
import stampDefeatUrl from '../../assets/main_bundle/textures/ui/stamp_defeat.webp';
import uiHomeBtnCampaignUrl from '../../assets/main_bundle/textures/ui/ui_home_btn_campaign.webp';
import uiHomeBtnArenaUrl from '../../assets/main_bundle/textures/ui/ui_home_btn_arena.webp';
import shareArenaCardUrl from '../../assets/remote_bundle/marketing/share_arena_card.webp';

// 8 套透明序列帧图集（4 核心首包 + 4 远程高阶）
import vfxMergeCinnabarUrl from '../../assets/main_bundle/vfx/vfx_merge_cinnabar_sheet.webp';
import vfxBrushSlashUrl from '../../assets/main_bundle/vfx/vfx_brush_slash_sheet.webp';
import vfxFirePillarYanUrl from '../../assets/main_bundle/vfx/vfx_fire_pillar_yan_sheet.webp';
import vfxWoodDetonateFenUrl from '../../assets/main_bundle/vfx/vfx_wood_detonate_fen_sheet.webp';
import vfxMeteorYanyanUrl from '../../assets/remote_bundle/vfx/vfx_meteor_yanyan_sheet.webp';
import vfxPrismLaserJingUrl from '../../assets/remote_bundle/vfx/vfx_prism_laser_jing_sheet.webp';
import vfxPaperweightSlamUrl from '../../assets/remote_bundle/vfx/vfx_paperweight_slam_sheet.webp';
import vfxHealCleanseMuUrl from '../../assets/remote_bundle/vfx/vfx_heal_cleanse_mu_sheet.webp';

// 14 句国风男声吟诵配音（11 个三阶神字 + 镇纸护印/大捷/惜败）
import voiceZhongUrl from '../../assets/remote_bundle/voices/voice_zhong.mp3';
import voiceZuoUrl from '../../assets/remote_bundle/voices/voice_zuo.mp3';
import voiceSenUrl from '../../assets/remote_bundle/voices/voice_sen.mp3';
import voiceYaoUrl from '../../assets/remote_bundle/voices/voice_yao.mp3';
import voiceYanyanUrl from '../../assets/remote_bundle/voices/voice_yanyan.mp3';
import voiceFenUrl from '../../assets/remote_bundle/voices/voice_fen.mp3';
import voiceDanUrl from '../../assets/remote_bundle/voices/voice_dan.mp3';
import voicePinUrl from '../../assets/remote_bundle/voices/voice_pin.mp3';
import voiceJingUrl from '../../assets/remote_bundle/voices/voice_jing.mp3';
import voiceZhaoUrl from '../../assets/remote_bundle/voices/voice_zhao.mp3';
import voiceZhaoSwampUrl from '../../assets/remote_bundle/voices/voice_zhao_swamp.mp3';
import voicePaperweightUrl from '../../assets/remote_bundle/voices/voice_paperweight.mp3';
import voiceVictoryUrl from '../../assets/remote_bundle/voices/voice_victory.mp3';
import voiceDefeatUrl from '../../assets/remote_bundle/voices/voice_defeat.mp3';

export type WebVfxKey =
  | 'merge_cinnabar'
  | 'brush_slash'
  | 'fire_pillar_yan'
  | 'wood_detonate_fen'
  | 'meteor_yanyan'
  | 'prism_laser_jing'
  | 'paperweight_slam'
  | 'heal_cleanse_mu';

export type WebVoiceKey =
  | '众'
  | '坐'
  | '森'
  | '垚'
  | '焱'
  | '焚'
  | '淡'
  | '品'
  | '晶'
  | '昭'
  | '沼'
  | 'paperweight'
  | 'victory'
  | 'defeat';

export interface WebVfxSheetMeta {
  url: string;
  cols: number;
  rows: number;
  frameCount: number;
  frameWidth: number;
  frameHeight: number;
  fps: number;
}

export const WEB_TEXTURE_URLS = {
  bgBattleScroll: bgBattleScrollUrl,
  bgHomeCamp: bgHomeCampUrl,
  bgXuanPaper: bgXuanPaperUrl,
  tileFrameT1: tileFrameT1Url,
  tileFrameT2: tileFrameT2Url,
  tileFrameT3: tileFrameT3Url,
  tileFrameHighlight: tileFrameHighlightUrl,
  uiInkstoneBench: uiInkstoneBenchUrl,
  uiInkPoolBtn: uiInkPoolBtnUrl,
  uiOmniInkDrop: uiOmniInkDropUrl,
  uiCommanderSealAlly: uiCommanderSealAllyUrl,
  uiCommanderSealEnemy: uiCommanderSealEnemyUrl,
  propBronzePaperweight: propBronzePaperweightUrl,
  stampVictory: stampVictoryUrl,
  stampDefeat: stampDefeatUrl,
  uiHomeBtnCampaign: uiHomeBtnCampaignUrl,
  uiHomeBtnArena: uiHomeBtnArenaUrl,
  shareArenaCard: shareArenaCardUrl,
} as const;

export const WEB_VFX_SHEETS: Record<WebVfxKey, WebVfxSheetMeta> = {
  merge_cinnabar: {
    url: vfxMergeCinnabarUrl,
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 160,
    fps: 15,
  },
  brush_slash: {
    url: vfxBrushSlashUrl,
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 160,
    fps: 18,
  },
  fire_pillar_yan: {
    url: vfxFirePillarYanUrl,
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 240,
    fps: 15,
  },
  wood_detonate_fen: {
    url: vfxWoodDetonateFenUrl,
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 160,
    fps: 15,
  },
  meteor_yanyan: {
    url: vfxMeteorYanyanUrl,
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 160,
    fps: 15,
  },
  prism_laser_jing: {
    url: vfxPrismLaserJingUrl,
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 240,
    fps: 16,
  },
  paperweight_slam: {
    url: vfxPaperweightSlamUrl,
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 160,
    fps: 15,
  },
  heal_cleanse_mu: {
    url: vfxHealCleanseMuUrl,
    cols: 4,
    rows: 3,
    frameCount: 12,
    frameWidth: 160,
    frameHeight: 160,
    fps: 12,
  },
};

export const WEB_VOICE_URLS: Record<WebVoiceKey, string> = {
  众: voiceZhongUrl,
  坐: voiceZuoUrl,
  森: voiceSenUrl,
  垚: voiceYaoUrl,
  焱: voiceYanyanUrl,
  焚: voiceFenUrl,
  淡: voiceDanUrl,
  品: voicePinUrl,
  晶: voiceJingUrl,
  昭: voiceZhaoUrl,
  沼: voiceZhaoSwampUrl,
  paperweight: voicePaperweightUrl,
  victory: voiceVictoryUrl,
  defeat: voiceDefeatUrl,
};

export function hasWebVoice(wordId: string): wordId is WebVoiceKey {
  return Object.prototype.hasOwnProperty.call(WEB_VOICE_URLS, wordId);
}

export function resolveWebVfxForWord(wordId: string, effectKey?: string): WebVfxKey | null {
  switch (wordId) {
    case '炎':
    case '火':
      return 'fire_pillar_yan';
    case '焚':
      return 'wood_detonate_fen';
    case '焱':
      return 'meteor_yanyan';
    case '晶':
      return 'prism_laser_jing';
    case '沐':
    case '全':
    case '休':
    case '灶':
    case '水':
      return 'heal_cleanse_mu';
    case '坐':
    case '垚':
      return 'paperweight_slam';
    default:
      break;
  }

  switch (effectKey) {
    case 'COLUMN_BURN':
    case 'SINGLE_BURN':
      return 'fire_pillar_yan';
    case 'DETONATE_WOOD':
      return 'wood_detonate_fen';
    case 'METEOR_ALL':
      return 'meteor_yanyan';
    case 'PRISM_PIERCE_LASER':
      return 'prism_laser_jing';
    case 'CLEANSE_TEAM_HEAL':
    case 'TEAM_SHIELD':
    case 'AOE_REGEN_CAMP':
    case 'PERIODIC_SINGLE_HEAL':
    case 'SINGLE_HEAL_CLEANSE':
      return 'heal_cleanse_mu';
    case 'ENTRY_SLAM_STUN':
    case 'COLOSSUS_QUAKE':
      return 'paperweight_slam';
    default:
      return null;
  }
}

export class WebAssetPreloader {
  public readonly images = new Map<string, HTMLImageElement>();

  constructor() {
    this.injectCssVariables();
    this.preloadImage('tileFrameT1', WEB_TEXTURE_URLS.tileFrameT1);
    this.preloadImage('tileFrameT2', WEB_TEXTURE_URLS.tileFrameT2);
    this.preloadImage('tileFrameT3', WEB_TEXTURE_URLS.tileFrameT3);
    this.preloadImage('tileFrameHighlight', WEB_TEXTURE_URLS.tileFrameHighlight);

    (Object.keys(WEB_VFX_SHEETS) as WebVfxKey[]).forEach((key) => {
      this.preloadImage(`vfx:${key}`, WEB_VFX_SHEETS[key].url);
    });
  }

  public getReadyImage(id: string): HTMLImageElement | null {
    const img = this.images.get(id);
    if (img && img.complete && img.naturalWidth > 0) {
      return img;
    }
    return null;
  }

  private preloadImage(id: string, url: string): void {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    this.images.set(id, img);
  }

  private injectCssVariables(): void {
    const root = document.documentElement.style;
    root.setProperty('--art-battle-scroll', `url("${WEB_TEXTURE_URLS.bgBattleScroll}")`);
    root.setProperty('--art-home-camp', `url("${WEB_TEXTURE_URLS.bgHomeCamp}")`);
    root.setProperty('--art-xuan-paper', `url("${WEB_TEXTURE_URLS.bgXuanPaper}")`);
    root.setProperty('--art-tile-t1', `url("${WEB_TEXTURE_URLS.tileFrameT1}")`);
    root.setProperty('--art-tile-t2', `url("${WEB_TEXTURE_URLS.tileFrameT2}")`);
    root.setProperty('--art-tile-t3', `url("${WEB_TEXTURE_URLS.tileFrameT3}")`);
    root.setProperty('--art-tile-hl', `url("${WEB_TEXTURE_URLS.tileFrameHighlight}")`);
    root.setProperty('--art-inkstone-bench', `url("${WEB_TEXTURE_URLS.uiInkstoneBench}")`);
    root.setProperty('--art-ink-pool', `url("${WEB_TEXTURE_URLS.uiInkPoolBtn}")`);
    root.setProperty('--art-omni-drop', `url("${WEB_TEXTURE_URLS.uiOmniInkDrop}")`);
    root.setProperty('--art-seal-ally', `url("${WEB_TEXTURE_URLS.uiCommanderSealAlly}")`);
    root.setProperty('--art-seal-enemy', `url("${WEB_TEXTURE_URLS.uiCommanderSealEnemy}")`);
    root.setProperty('--art-paperweight', `url("${WEB_TEXTURE_URLS.propBronzePaperweight}")`);
    root.setProperty('--art-stamp-victory', `url("${WEB_TEXTURE_URLS.stampVictory}")`);
    root.setProperty('--art-stamp-defeat', `url("${WEB_TEXTURE_URLS.stampDefeat}")`);
    root.setProperty('--art-btn-campaign', `url("${WEB_TEXTURE_URLS.uiHomeBtnCampaign}")`);
    root.setProperty('--art-btn-arena', `url("${WEB_TEXTURE_URLS.uiHomeBtnArena}")`);
    root.setProperty('--art-share-card', `url("${WEB_TEXTURE_URLS.shareArenaCard}")`);
  }
}
