import { memo, type SVGProps } from 'react';

export type CadIconName =
  | 'new'
  | 'open'
  | 'save'
  | 'saveAs'
  | 'export'
  | 'dxfPlus'
  | 'undo'
  | 'redo'
  | 'line'
  | 'polyline'
  | 'circle'
  | 'circleDia'
  | 'circle2p'
  | 'circle3p'
  | 'circleTtr'
  | 'arc'
  | 'arcCse'
  | 'arcSer'
  | 'rectangle'
  | 'polygon'
  | 'slot'
  | 'ellipse'
  | 'spline'
  | 'xline'
  | 'ray'
  | 'boundary'
  | 'hatch'
  | 'move'
  | 'copy'
  | 'stretch'
  | 'rotate'
  | 'mirror'
  | 'scale'
  | 'align'
  | 'trim'
  | 'extend'
  | 'fillet'
  | 'chamfer'
  | 'arrayRect'
  | 'arrayPolar'
  | 'erase'
  | 'explode'
  | 'offset'
  | 'join'
  | 'break'
  | 'lengthen'
  | 'overkill'
  | 'repair'
  | 'text'
  | 'mtext'
  | 'dimension'
  | 'dimCont'
  | 'dimBase'
  | 'mleader'
  | 'centermark'
  | 'centerline'
  | 'layers'
  | 'layerOn'
  | 'layerOff'
  | 'layerFreeze'
  | 'layerThaw'
  | 'layerLock'
  | 'layerUnlock'
  | 'aciColor'
  | 'linetype'
  | 'matchprop'
  | 'block'
  | 'insert'
  | 'purge'
  | 'units'
  | 'plot'
  | 'measure'
  | 'qselect'
  | 'selectSimilar'
  | 'copyClip'
  | 'copyBase'
  | 'pasteClip'
  | 'pasteBlock'
  | 'select'
  | 'zoomFit'
  | 'properties'
  | 'advanced'
  | 'grid'
  | 'gridSnap'
  | 'ortho'
  | 'polar'
  | 'osnap'
  | 'otrack'
  | 'dyn'
  | 'settings'
  | 'osnapEndpoint'
  | 'osnapMidpoint'
  | 'osnapCenter'
  | 'osnapQuadrant'
  | 'osnapIntersection'
  | 'osnapPerpendicular'
  | 'osnapTangent'
  | 'osnapNearest'
  | 'chevronDown'
  | 'chevronUp';

interface CadIconProps extends SVGProps<SVGSVGElement> {
  name: CadIconName;
  size?: number;
}

const STROKE = '#DCE4EE';
const ACCENT = '#4FA3FF';
const GREEN = '#59D98E';
const AMBER = '#F5B84B';
const MUTED = '#8EA0B5';

/** Crisp AutoCAD 2026 dark-theme vector drafting iconography. */
export const CadIcon = memo(function CadIcon({ name, size = 16, className, ...rest }: CadIconProps) {
  const common: SVGProps<SVGSVGElement> = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: STROKE,
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    className: className ? `cad-svg-icon ${className}` : 'cad-svg-icon',
    ...rest,
  };

  switch (name) {
    case 'new':
      return (
        <svg {...common}>
          <path d="M6 3h8l4 4v14H6V3z" />
          <path d="M14 3v4h4" />
          <path d="M12 11v6M9 14h6" stroke={ACCENT} />
        </svg>
      );
    case 'open':
      return (
        <svg {...common}>
          <path d="M3 7h6l2 2h10v10H3V7z" />
          <path d="M3 19l3-7h15l-3 7H3z" fill="rgba(79,163,255,0.16)" stroke={AMBER} />
        </svg>
      );
    case 'save':
      return (
        <svg {...common}>
          <path d="M5 4h11l3 3v13H5V4z" />
          <rect x="8" y="4" width="7" height="5" fill="rgba(79,163,255,0.2)" />
          <rect x="8" y="13" width="8" height="7" stroke={ACCENT} />
        </svg>
      );
    case 'saveAs':
      return (
        <svg {...common}>
          <path d="M4 4h10l3 3v13H4V4z" />
          <path d="M14 14l5-5 2 2-5 5-3 1 1-3z" stroke={AMBER} fill="rgba(245,184,75,0.2)" />
        </svg>
      );
    case 'export':
      return (
        <svg {...common}>
          <path d="M12 4v11m0 0l-4-4m4 4l4-4" stroke={ACCENT} />
          <path d="M4 17v3h16v-3" />
        </svg>
      );
    case 'dxfPlus':
      return (
        <svg {...common}>
          <rect x="3" y="4" width="14" height="16" rx="1.5" />
          <path d="M6 12h8M10 8v8" stroke={GREEN} />
          <path d="M17 15l4 0M19 13v4" stroke={AMBER} />
        </svg>
      );
    case 'undo':
      return (
        <svg {...common}>
          <path d="M9 7L4 12l5 5" stroke={ACCENT} />
          <path d="M4 12h11a5 5 0 0 1 0 10h-2" />
        </svg>
      );
    case 'redo':
      return (
        <svg {...common}>
          <path d="M15 7l5 5-5 5" stroke={ACCENT} />
          <path d="M20 12H9a5 5 0 0 0 0 10h2" />
        </svg>
      );
    case 'line':
      return (
        <svg {...common}>
          <line x1="5" y1="19" x2="19" y2="5" />
          <rect x="3.5" y="17.5" width="3" height="3" fill={ACCENT} stroke={ACCENT} />
          <rect x="17.5" y="3.5" width="3" height="3" fill={ACCENT} stroke={ACCENT} />
        </svg>
      );
    case 'polyline':
      return (
        <svg {...common}>
          <path d="M4 17h7a4 4 0 0 0 0-8H9" />
          <line x1="9" y1="9" x2="19" y2="6" />
          <rect x="2.8" y="15.8" width="2.5" height="2.5" fill={ACCENT} stroke={ACCENT} />
          <rect x="9.8" y="15.8" width="2.5" height="2.5" fill={ACCENT} stroke={ACCENT} />
          <rect x="17.8" y="4.8" width="2.5" height="2.5" fill={ACCENT} stroke={ACCENT} />
        </svg>
      );
    case 'circle':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <line x1="12" y1="12" x2="17.5" y2="6.5" stroke={ACCENT} />
          <rect x="10.8" y="10.8" width="2.4" height="2.4" fill={ACCENT} stroke={ACCENT} />
        </svg>
      );
    case 'circleDia':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <line x1="6.3" y1="17.7" x2="17.7" y2="6.3" stroke={ACCENT} />
          <circle cx="12" cy="12" r="1.4" fill={ACCENT} stroke="none" />
        </svg>
      );
    case 'circle2p':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <rect x="2.8" y="10.8" width="2.4" height="2.4" fill={ACCENT} stroke={ACCENT} />
          <rect x="18.8" y="10.8" width="2.4" height="2.4" fill={ACCENT} stroke={ACCENT} />
        </svg>
      );
    case 'circle3p':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <rect x="10.8" y="2.8" width="2.4" height="2.4" fill={ACCENT} stroke={ACCENT} />
          <rect x="3.8" y="14.8" width="2.4" height="2.4" fill={ACCENT} stroke={ACCENT} />
          <rect x="17.8" y="14.8" width="2.4" height="2.4" fill={ACCENT} stroke={ACCENT} />
        </svg>
      );
    case 'circleTtr':
      return (
        <svg {...common}>
          <line x1="3" y1="19" x2="21" y2="19" stroke={MUTED} />
          <line x1="5" y1="3" x2="5" y2="21" stroke={MUTED} />
          <circle cx="12" cy="12" r="7" />
          <circle cx="5" cy="12" r="1.6" fill={GREEN} stroke="none" />
          <circle cx="12" cy="19" r="1.6" fill={GREEN} stroke="none" />
        </svg>
      );
    case 'arc':
    case 'arcCse':
    case 'arcSer':
      return (
        <svg {...common}>
          <path d="M6 19A13 13 0 0 1 19 6" />
          <rect x="4.8" y="17.8" width="2.4" height="2.4" fill={ACCENT} stroke={ACCENT} />
          <rect x="9.3" y="9.3" width="2.4" height="2.4" fill={ACCENT} stroke={ACCENT} />
          <rect x="17.8" y="4.8" width="2.4" height="2.4" fill={ACCENT} stroke={ACCENT} />
        </svg>
      );
    case 'rectangle':
      return (
        <svg {...common}>
          <rect x="4" y="6" width="16" height="12" />
          <rect x="2.8" y="4.8" width="2.4" height="2.4" fill={ACCENT} stroke={ACCENT} />
          <rect x="18.8" y="16.8" width="2.4" height="2.4" fill={ACCENT} stroke={ACCENT} />
        </svg>
      );
    case 'polygon':
      return (
        <svg {...common}>
          <polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" />
          <rect x="10.8" y="10.8" width="2.4" height="2.4" fill={ACCENT} stroke={ACCENT} />
        </svg>
      );
    case 'slot':
      return (
        <svg {...common}>
          <rect x="3" y="7" width="18" height="10" rx="5" />
          <circle cx="8" cy="12" r="1.3" fill={ACCENT} stroke="none" />
          <circle cx="16" cy="12" r="1.3" fill={ACCENT} stroke="none" />
        </svg>
      );
    case 'ellipse':
      return (
        <svg {...common}>
          <ellipse cx="12" cy="12" rx="9" ry="5.5" />
          <rect x="10.8" y="10.8" width="2.4" height="2.4" fill={ACCENT} stroke={ACCENT} />
          <rect x="19.8" y="10.8" width="2.2" height="2.2" fill={ACCENT} stroke={ACCENT} />
        </svg>
      );
    case 'spline':
      return (
        <svg {...common}>
          <path d="M3 18C7 4 17 20 21 6" />
          <rect x="2" y="17" width="2.2" height="2.2" fill={ACCENT} stroke={ACCENT} />
          <rect x="10.9" y="10.9" width="2.2" height="2.2" fill={ACCENT} stroke={ACCENT} />
          <rect x="19.8" y="5" width="2.2" height="2.2" fill={ACCENT} stroke={ACCENT} />
        </svg>
      );
    case 'xline':
      return (
        <svg {...common}>
          <line x1="2" y1="12" x2="22" y2="12" strokeDasharray="3 2" stroke={ACCENT} />
          <path d="M5 9l-3 3 3 3M19 9l3 3-3 3" stroke={ACCENT} />
        </svg>
      );
    case 'ray':
      return (
        <svg {...common}>
          <line x1="4" y1="16" x2="21" y2="7" stroke={ACCENT} />
          <rect x="3" y="15" width="2.5" height="2.5" fill={STROKE} stroke={STROKE} />
          <path d="M17 6l4 1-1.5 4" stroke={ACCENT} />
        </svg>
      );
    case 'boundary':
      return (
        <svg {...common}>
          <rect x="4" y="5" width="16" height="14" stroke={GREEN} />
          <path d="M12 9v6M9 12h6" stroke={ACCENT} />
        </svg>
      );
    case 'hatch':
      return (
        <svg {...common}>
          <rect x="4" y="4" width="16" height="16" />
          <path d="M4 10l6-6M4 16L16 4M8 20L20 8M14 20l6-6" stroke={ACCENT} strokeWidth={1.2} />
        </svg>
      );
    case 'move':
      return (
        <svg {...common}>
          <path d="M12 3v18M3 12h18" />
          <path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
        </svg>
      );
    case 'copy':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="4" stroke={MUTED} />
          <circle cx="15" cy="16" r="4" stroke={ACCENT} />
          <path d="M13 6h5v5" stroke={STROKE} />
        </svg>
      );
    case 'stretch':
      return (
        <svg {...common}>
          <path d="M4 6h7v12H4V6z" stroke={MUTED} />
          <path d="M11 6h7l2 12h-9" stroke={ACCENT} />
          <path d="M12 12h7m-2-2l2 2-2 2" stroke={STROKE} />
        </svg>
      );
    case 'rotate':
      return (
        <svg {...common}>
          <path d="M19 12a7 7 0 1 1-2.5-5.4" />
          <path d="M17 3v4.5h-4.5" stroke={ACCENT} />
        </svg>
      );
    case 'mirror':
      return (
        <svg {...common}>
          <polygon points="4,18 9,6 9,18" stroke={MUTED} />
          <line x1="12" y1="3" x2="12" y2="21" strokeDasharray="2.5 2" stroke={AMBER} />
          <polygon points="20,18 15,6 15,18" stroke={ACCENT} fill="rgba(79,163,255,0.2)" />
        </svg>
      );
    case 'scale':
      return (
        <svg {...common}>
          <rect x="4" y="12" width="8" height="8" stroke={MUTED} />
          <rect x="4" y="4" width="16" height="16" stroke={ACCENT} />
          <path d="M13 11l5-5m-3 0h3v3" stroke={STROKE} />
        </svg>
      );
    case 'align':
      return (
        <svg {...common}>
          <line x1="4" y1="5" x2="10" y2="11" stroke={MUTED} />
          <line x1="14" y1="19" x2="20" y2="13" stroke={ACCENT} />
          <path d="M7 15h10m-3-3l3 3-3 3" stroke={AMBER} />
        </svg>
      );
    case 'trim':
      return (
        <svg {...common}>
          <line x1="4" y1="17" x2="20" y2="7" stroke={ACCENT} />
          <line x1="7" y1="5" x2="12" y2="12" />
          <line x1="12" y1="12" x2="17" y2="19" strokeDasharray="2 2" stroke={MUTED} />
        </svg>
      );
    case 'extend':
      return (
        <svg {...common}>
          <line x1="18" y1="4" x2="18" y2="20" stroke={ACCENT} />
          <line x1="4" y1="12" x2="12" y2="12" />
          <line x1="12" y1="12" x2="18" y2="12" strokeDasharray="2 2" stroke={GREEN} />
        </svg>
      );
    case 'fillet':
      return (
        <svg {...common}>
          <path d="M5 19V11a6 6 0 0 1 6-6h8" />
          <path d="M5 11a6 6 0 0 1 6-6" stroke={ACCENT} strokeWidth={2} />
        </svg>
      );
    case 'chamfer':
      return (
        <svg {...common}>
          <path d="M5 19V11l6-6h8" />
          <line x1="5" y1="11" x2="11" y2="5" stroke={ACCENT} strokeWidth={2} />
        </svg>
      );
    case 'arrayRect':
      return (
        <svg {...common}>
          <rect x="4" y="4" width="6" height="6" stroke={ACCENT} />
          <rect x="14" y="4" width="6" height="6" />
          <rect x="4" y="14" width="6" height="6" />
          <rect x="14" y="14" width="6" height="6" />
        </svg>
      );
    case 'arrayPolar':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="2" fill={ACCENT} stroke="none" />
          <circle cx="12" cy="5" r="2.2" />
          <circle cx="18" cy="15.5" r="2.2" />
          <circle cx="6" cy="15.5" r="2.2" />
        </svg>
      );
    case 'erase':
      return (
        <svg {...common}>
          <path d="M7 19h13" stroke={ACCENT} />
          <path d="M5 15l9-9 5 5-7 7H7l-2-3z" fill="rgba(245,184,75,0.22)" stroke={AMBER} />
        </svg>
      );
    case 'explode':
      return (
        <svg {...common}>
          <rect x="6" y="7" width="10" height="10" stroke={ACCENT} />
          <path d="M16 7l4-4M16 17l4 4M6 7L3 4" stroke={AMBER} />
        </svg>
      );
    case 'offset':
      return (
        <svg {...common}>
          <path d="M4 17V9a5 5 0 0 1 5-5h10" stroke={MUTED} />
          <path d="M9 20v-7a4 4 0 0 1 4-4h7" stroke={ACCENT} />
        </svg>
      );
    case 'join':
      return (
        <svg {...common}>
          <line x1="3" y1="12" x2="9" y2="12" />
          <line x1="15" y1="12" x2="21" y2="12" />
          <path d="M9 12h6" stroke={GREEN} strokeWidth={2} />
          <path d="M10 8l-2 4 2 4M14 8l2 4-2 4" stroke={ACCENT} />
        </svg>
      );
    case 'break':
      return (
        <svg {...common}>
          <line x1="3" y1="12" x2="9" y2="12" />
          <line x1="15" y1="12" x2="21" y2="12" />
          <path d="M10 8l4 8" stroke={AMBER} />
        </svg>
      );
    case 'lengthen':
      return (
        <svg {...common}>
          <line x1="4" y1="12" x2="14" y2="12" />
          <path d="M14 12h6m-3-3l3 3-3 3" stroke={ACCENT} />
        </svg>
      );
    case 'overkill':
      return (
        <svg {...common}>
          <line x1="4" y1="15" x2="18" y2="9" stroke={MUTED} />
          <line x1="6" y1="12" x2="20" y2="6" stroke={AMBER} />
          <path d="M6 19l12-2" stroke={GREEN} strokeWidth={2} />
        </svg>
      );
    case 'repair':
      return (
        <svg {...common}>
          <path d="M5 17V7h6" />
          <path d="M13 7h6v10H5" />
          <circle cx="12" cy="7" r="2.2" stroke={AMBER} strokeWidth={1.8} />
          <path d="M9 14l2 2 4-4" stroke={GREEN} strokeWidth={1.8} />
        </svg>
      );
    case 'text':
      return (
        <svg {...common}>
          <path d="M6 19L12 5l6 14M8.5 14h7" strokeWidth={1.8} />
        </svg>
      );
    case 'mtext':
      return (
        <svg {...common}>
          <path d="M4 17L8.5 6 13 17M5.5 13.5h6" />
          <path d="M15 8h6M15 12h6M15 16h4" stroke={ACCENT} />
        </svg>
      );
    case 'dimension':
      return (
        <svg {...common}>
          <line x1="5" y1="5" x2="5" y2="18" />
          <line x1="19" y1="5" x2="19" y2="18" />
          <line x1="5" y1="10" x2="19" y2="10" stroke={AMBER} />
          <path d="M8 8l-3 2 3 2M16 8l3 2-3 2" stroke={AMBER} />
        </svg>
      );
    case 'dimCont':
      return (
        <svg {...common}>
          <line x1="4" y1="6" x2="4" y2="18" />
          <line x1="12" y1="6" x2="12" y2="18" />
          <line x1="20" y1="6" x2="20" y2="18" />
          <line x1="4" y1="11" x2="20" y2="11" stroke={ACCENT} />
        </svg>
      );
    case 'dimBase':
      return (
        <svg {...common}>
          <line x1="4" y1="5" x2="4" y2="19" />
          <line x1="13" y1="10" x2="13" y2="19" />
          <line x1="20" y1="5" x2="20" y2="19" />
          <line x1="4" y1="8" x2="20" y2="8" stroke={AMBER} />
          <line x1="4" y1="13" x2="13" y2="13" stroke={ACCENT} />
        </svg>
      );
    case 'mleader':
      return (
        <svg {...common}>
          <path d="M4 18l6-9h10" stroke={ACCENT} />
          <path d="M4 18l1-4 3 2-4 2z" fill={ACCENT} stroke="none" />
          <line x1="12" y1="6" x2="19" y2="6" />
        </svg>
      );
    case 'centermark':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="7" stroke={MUTED} />
          <line x1="12" y1="3" x2="12" y2="21" stroke={ACCENT} />
          <line x1="3" y1="12" x2="21" y2="12" stroke={ACCENT} />
        </svg>
      );
    case 'centerline':
      return (
        <svg {...common}>
          <line x1="5" y1="5" x2="5" y2="19" stroke={MUTED} />
          <line x1="19" y1="5" x2="19" y2="19" stroke={MUTED} />
          <line x1="12" y1="3" x2="12" y2="21" strokeDasharray="5 2 1.5 2" stroke={AMBER} />
        </svg>
      );
    case 'layers':
      return (
        <svg {...common}>
          <polygon points="12,4 21,8.5 12,13 3,8.5" fill="rgba(79,163,255,0.22)" stroke={ACCENT} />
          <polyline points="3,12.5 12,17 21,12.5" />
          <polyline points="3,16.5 12,21 21,16.5" stroke={MUTED} />
        </svg>
      );
    case 'layerOn':
      return (
        <svg {...common}>
          <path d="M9 17h6M10 20h4M12 3a5 5 0 0 0-3 9v2h6v-2a5 5 0 0 0-3-9z" fill="rgba(245,184,75,0.35)" stroke={AMBER} />
        </svg>
      );
    case 'layerOff':
      return (
        <svg {...common}>
          <path d="M9 17h6M10 20h4M12 3a5 5 0 0 0-3 9v2h6v-2a5 5 0 0 0-3-9z" stroke={MUTED} />
        </svg>
      );
    case 'layerThaw':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" fill="rgba(245,184,75,0.35)" stroke={AMBER} />
          <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" stroke={AMBER} />
        </svg>
      );
    case 'layerFreeze':
      return (
        <svg {...common}>
          <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" stroke={ACCENT} />
        </svg>
      );
    case 'layerLock':
      return (
        <svg {...common}>
          <rect x="6" y="11" width="12" height="9" rx="1.5" fill="rgba(245,184,75,0.28)" stroke={AMBER} />
          <path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" stroke={AMBER} />
        </svg>
      );
    case 'layerUnlock':
      return (
        <svg {...common}>
          <rect x="6" y="11" width="12" height="9" rx="1.5" stroke={MUTED} />
          <path d="M8.5 11V8a3.5 3.5 0 0 1 6.5-1.5" stroke={MUTED} />
        </svg>
      );
    case 'aciColor':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" stroke={MUTED} />
          <path d="M12 4a8 8 0 0 1 8 8h-8V4z" fill="#FF5959" stroke="none" />
          <path d="M20 12a8 8 0 0 1-8 8v-8h8z" fill="#4FA3FF" stroke="none" />
          <path d="M12 20a8 8 0 0 1-8-8h8v8z" fill="#59D98E" stroke="none" />
          <path d="M4 12a8 8 0 0 1 8-8v8H4z" fill="#F5B84B" stroke="none" />
        </svg>
      );
    case 'linetype':
      return (
        <svg {...common}>
          <line x1="3" y1="7" x2="21" y2="7" />
          <line x1="3" y1="12" x2="21" y2="12" strokeDasharray="4 2.5" stroke={ACCENT} />
          <line x1="3" y1="17" x2="21" y2="17" strokeDasharray="6 2 1.5 2" stroke={AMBER} />
        </svg>
      );
    case 'matchprop':
      return (
        <svg {...common}>
          <path d="M14 4l6 6-8 8-6-6 8-8z" stroke={ACCENT} />
          <path d="M6 12l-2 7 7-2" fill="rgba(245,184,75,0.3)" stroke={AMBER} />
        </svg>
      );
    case 'block':
      return (
        <svg {...common}>
          <rect x="4" y="4" width="16" height="16" rx="1" stroke={ACCENT} />
          <circle cx="10" cy="10" r="3" />
          <rect x="12" y="12" width="5" height="5" />
        </svg>
      );
    case 'insert':
      return (
        <svg {...common}>
          <rect x="4" y="10" width="12" height="10" />
          <path d="M15 4v7m0 0l-3-3m3 3l3-3" stroke={ACCENT} />
        </svg>
      );
    case 'purge':
      return (
        <svg {...common}>
          <path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13" />
          <path d="M10 11v5M14 11v5" stroke={AMBER} />
        </svg>
      );
    case 'units':
      return (
        <svg {...common}>
          <rect x="3" y="8" width="18" height="8" rx="1" />
          <path d="M7 8v3M11 8v4M15 8v3M19 8v3" stroke={AMBER} />
        </svg>
      );
    case 'plot':
      return (
        <svg {...common}>
          <path d="M7 8V4h10v4" />
          <rect x="4" y="8" width="16" height="8" rx="1.5" />
          <rect x="7" y="13" width="10" height="7" fill="rgba(79,163,255,0.18)" stroke={ACCENT} />
        </svg>
      );
    case 'measure':
      return (
        <svg {...common}>
          <path d="M3 16L16 3l5 5L8 21 3 16z" stroke={AMBER} />
          <path d="M8 11l2 2M11 8l2 2M14 5l2 2" stroke={STROKE} />
        </svg>
      );
    case 'qselect':
      return (
        <svg {...common}>
          <polygon points="4,5 20,5 14,12 14,19 10,17 10,12" stroke={ACCENT} />
          <path d="M18 13l-2 4h3l-2 4" stroke={AMBER} />
        </svg>
      );
    case 'selectSimilar':
      return (
        <svg {...common}>
          <rect x="4" y="4" width="7" height="7" stroke={ACCENT} />
          <rect x="13" y="13" width="7" height="7" stroke={ACCENT} />
          <path d="M13 7h6M5 17h6" stroke={MUTED} />
        </svg>
      );
    case 'copyClip':
      return (
        <svg {...common}>
          <rect x="8" y="8" width="11" height="12" rx="1" stroke={ACCENT} />
          <path d="M5 16V5h10" stroke={MUTED} />
        </svg>
      );
    case 'copyBase':
      return (
        <svg {...common}>
          <rect x="8" y="7" width="11" height="12" rx="1" stroke={ACCENT} />
          <circle cx="8" cy="19" r="2.2" fill={AMBER} stroke="none" />
          <path d="M5 19h6M8 16v6" stroke={AMBER} />
        </svg>
      );
    case 'pasteClip':
      return (
        <svg {...common}>
          <rect x="6" y="5" width="12" height="15" rx="1.5" />
          <rect x="9" y="3" width="6" height="3.5" rx="0.8" fill={AMBER} stroke="none" />
          <path d="M9 12h6M9 15.5h4" stroke={ACCENT} />
        </svg>
      );
    case 'pasteBlock':
      return (
        <svg {...common}>
          <rect x="5" y="5" width="11" height="14" rx="1.2" />
          <rect x="11" y="11" width="9" height="9" rx="1" fill="rgba(79,163,255,0.22)" stroke={ACCENT} />
        </svg>
      );
    case 'select':
      return (
        <svg {...common}>
          <polygon points="5,4 18,12 12,13.5 10,20" fill="rgba(220,228,238,0.2)" />
        </svg>
      );
    case 'zoomFit':
      return (
        <svg {...common}>
          <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" stroke={ACCENT} />
          <rect x="8" y="8" width="8" height="8" />
        </svg>
      );
    case 'properties':
      return (
        <svg {...common}>
          <rect x="4" y="4" width="16" height="16" rx="1.5" />
          <line x1="10" y1="4" x2="10" y2="20" stroke={MUTED} />
          <line x1="4" y1="9" x2="20" y2="9" stroke={MUTED} />
          <line x1="4" y1="14" x2="20" y2="14" stroke={MUTED} />
        </svg>
      );
    case 'advanced':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3.5" stroke={ACCENT} />
          <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
        </svg>
      );
    case 'grid':
      return (
        <svg {...common}>
          <path d="M4 8h16M4 12h16M4 16h16M8 4v16M12 4v16M16 4v16" strokeWidth={1.3} />
        </svg>
      );
    case 'gridSnap':
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="1.3" fill={STROKE} stroke="none" />
          <circle cx="12" cy="6" r="1.3" fill={STROKE} stroke="none" />
          <circle cx="18" cy="6" r="1.3" fill={STROKE} stroke="none" />
          <circle cx="6" cy="12" r="1.3" fill={STROKE} stroke="none" />
          <circle cx="12" cy="12" r="2" fill={ACCENT} stroke="none" />
          <circle cx="18" cy="12" r="1.3" fill={STROKE} stroke="none" />
          <circle cx="6" cy="18" r="1.3" fill={STROKE} stroke="none" />
          <circle cx="12" cy="18" r="1.3" fill={STROKE} stroke="none" />
          <circle cx="18" cy="18" r="1.3" fill={STROKE} stroke="none" />
        </svg>
      );
    case 'ortho':
      return (
        <svg {...common}>
          <path d="M6 4v14h14" strokeWidth={1.7} />
          <path d="M6 12h6v6" stroke={ACCENT} />
        </svg>
      );
    case 'polar':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="7.5" stroke={MUTED} />
          <line x1="12" y1="12" x2="19.5" y2="12" />
          <line x1="12" y1="12" x2="17.3" y2="6.7" stroke={ACCENT} strokeWidth={1.8} />
        </svg>
      );
    case 'osnap':
      return (
        <svg {...common}>
          <rect x="4" y="6" width="14" height="14" stroke={MUTED} />
          <rect x="14.5" y="3.5" width="5.5" height="5.5" stroke={GREEN} fill="rgba(89,217,142,0.22)" />
        </svg>
      );
    case 'otrack':
      return (
        <svg {...common}>
          <line x1="4" y1="18" x2="19" y2="18" strokeDasharray="2.5 2" stroke={GREEN} />
          <line x1="12" y1="4" x2="12" y2="18" strokeDasharray="2.5 2" stroke={GREEN} />
          <path d="M9.5 18h5M12 15.5v5" stroke={ACCENT} />
        </svg>
      );
    case 'dyn':
      return (
        <svg {...common}>
          <path d="M6 4v8M2 8h8" stroke={STROKE} />
          <rect x="10" y="12" width="11" height="7" rx="1" fill="rgba(79,163,255,0.2)" stroke={ACCENT} />
          <line x1="12.5" y1="15.5" x2="18.5" y2="15.5" stroke={STROKE} />
        </svg>
      );
    case 'settings':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4L18 18M18 6l-1.6 1.6M7.6 16.4L6 18" />
        </svg>
      );
    case 'osnapEndpoint':
      return (
        <svg {...common} stroke={GREEN} strokeWidth={1.9}>
          <rect x="5" y="5" width="14" height="14" />
        </svg>
      );
    case 'osnapMidpoint':
      return (
        <svg {...common} stroke={GREEN} strokeWidth={1.9}>
          <polygon points="12,4 20,19 4,19" />
        </svg>
      );
    case 'osnapCenter':
      return (
        <svg {...common} stroke={GREEN} strokeWidth={1.9}>
          <circle cx="12" cy="12" r="7.5" />
          <circle cx="12" cy="12" r="1.2" fill={GREEN} stroke="none" />
        </svg>
      );
    case 'osnapQuadrant':
      return (
        <svg {...common} stroke={GREEN} strokeWidth={1.9}>
          <polygon points="12,4 20,12 12,20 4,12" />
        </svg>
      );
    case 'osnapIntersection':
      return (
        <svg {...common} stroke={GREEN} strokeWidth={2}>
          <line x1="5" y1="5" x2="19" y2="19" />
          <line x1="19" y1="5" x2="5" y2="19" />
        </svg>
      );
    case 'osnapPerpendicular':
      return (
        <svg {...common} stroke={GREEN} strokeWidth={1.9}>
          <path d="M5 4v15h15" />
          <path d="M5 12h7v7" />
        </svg>
      );
    case 'osnapTangent':
      return (
        <svg {...common} stroke={GREEN} strokeWidth={1.9}>
          <line x1="4" y1="6" x2="20" y2="6" />
          <circle cx="12" cy="13.5" r="6" />
        </svg>
      );
    case 'osnapNearest':
      return (
        <svg {...common} stroke={GREEN} strokeWidth={1.9}>
          <polygon points="5,5 19,5 5,19 19,19" />
        </svg>
      );
    case 'chevronDown':
      return (
        <svg {...common} strokeWidth={2}>
          <polyline points="6,9 12,15 18,9" />
        </svg>
      );
    case 'chevronUp':
      return (
        <svg {...common} strokeWidth={2}>
          <polyline points="6,15 12,9 18,15" />
        </svg>
      );
  }
});
