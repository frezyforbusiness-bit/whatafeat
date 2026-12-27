import { normalizeSeed, hashSeed, initials } from "@/lib/artwork-seed";

/** background, pattern, ink */
const PALETTES = [
  ["#d9482b", "#f7a48f", "#220803"],
  ["#3f55c9", "#aab6f5", "#060a26"],
  ["#d6a721", "#f7e2a0", "#231a00"],
  ["#c43f74", "#f3adc8", "#26040f"],
  ["#148a69", "#97dcc4", "#021c14"],
  ["#7746cf", "#cbb4f5", "#120328"],
  ["#5b6470", "#c3cad3", "#0c0f13"],
  ["#2787b3", "#a9d9ee", "#031a25"],
  ["#8c3b2e", "#e2a598", "#1c0603"],
  ["#e8dcc6", "#b39f7c", "#2a2115"],
  ["#2f6b3f", "#a3d1ae", "#04160a"],
  ["#b6488f", "#ebb3d8", "#22041a"],
] as const;

type Props = {
  /** Artist or track name: the same name always gets the same cover. */
  seed?: string;
  kind?: "artist" | "track";
  src?: string;
  alt?: string;
  className?: string;
};

export function Artwork({ seed = "", kind = "artist", src, alt, className = "" }: Props) {
  const label = alt ?? (seed ? `${seed} artwork` : "artwork");
  // eslint-disable-next-line @next/next/no-img-element -- blob URLs and private redirects
  if (src) return <img src={src} alt={label} className={`cover cover-photo ${className}`} />;

  const name = normalizeSeed(seed);
  const hash = hashSeed(`${kind}:${name}`);
  const [bg, tone, ink] = name ? PALETTES[hash % PALETTES.length] : ["#2a2a2a", "#3a3a3a", "#8a8a8a"];
  const shape = Math.floor(hash / PALETTES.length);

  return (
    <div role="img" aria-label={label} className={`cover ${className}`}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" aria-hidden="true" style={{ display: "block" }}>
        <rect width="100" height="100" fill={bg} />
        {kind === "track" ? (
          <TrackArt hash={hash} shape={shape} tone={tone} ink={ink} />
        ) : (
          <>
            <Pattern shape={shape} tone={tone} />
            <text x="50" y="52" fill={ink} fontSize="46" fontWeight="800" letterSpacing="-3" textAnchor="middle" dominantBaseline="central">
              {initials(seed)}
            </text>
          </>
        )}
      </svg>
    </div>
  );
}

function Pattern({ shape, tone }: { shape: number; tone: string }) {
  switch (shape % 4) {
    case 0:
      return (
        <g fill="none" stroke={tone} strokeWidth="5" opacity=".55">
          {[14, 28, 42, 56, 70, 84].map((r) => <circle key={r} cx="88" cy="14" r={r} />)}
        </g>
      );
    case 1:
      return (
        <g stroke={tone} strokeWidth="9" opacity=".45">
          {[-60, -36, -12, 12, 36, 60, 84].map((x) => <path key={x} d={`M${x} 105 L${x + 70} -5`} />)}
        </g>
      );
    case 2:
      return <path d="M0 100 A50 50 0 0 1 100 100 Z M0 0 H50 A50 50 0 0 1 0 50 Z M100 0 V50 A50 50 0 0 1 50 0 Z" fill={tone} opacity=".5" />;
    default:
      return <circle cx="22" cy="80" r="52" fill={tone} opacity=".55" />;
  }
}

function TrackArt({ hash, shape, tone, ink }: { hash: number; shape: number; tone: string; ink: string }) {
  const heights = waveHeights(hash);
  switch (shape % 4) {
    case 0:
      return <Waveform hash={hash} tone={tone} ink={ink} />;
    case 1:
      return (
        <g fill="none" strokeWidth="2.6">
          {heights.slice(0, 7).map((h, i) => <circle key={i} cx="50" cy="50" r={8 + i * 6} stroke={i % 2 ? tone : ink} strokeDasharray={`${h * 1.6} ${70 - h}`} strokeLinecap="round" />)}
        </g>
      );
    case 2:
      return (
        <g fill="none" stroke={tone} strokeWidth="2.4">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => <path key={i} d={`M-5 ${20 + i * 10} Q25 ${20 + i * 10 - heights[i] / 2} 50 ${20 + i * 10} T105 ${20 + i * 10}`} stroke={i === hash % 7 ? ink : tone} />)}
        </g>
      );
    default:
      return (
        <g>
          {heights.slice(0, 9).flatMap((h, x) => Array.from({ length: Math.ceil(h / 8) }, (_, y) => <circle key={`${x}-${y}`} cx={14 + x * 9} cy={84 - y * 9} r="3.2" fill={y === Math.ceil(h / 8) - 1 ? ink : tone} />))}
        </g>
      );
  }
}

function Waveform({ hash, tone, ink }: { hash: number; tone: string; ink: string }) {
  const played = 4 + (hash % 5);
  return (
    <g>
      {waveHeights(hash).map((height, i) => {
        return (
          <rect key={i} x={6 + i * 7} y={50 - height / 2} width="4" height={height} rx="2" fill={i < played ? ink : tone} />
        );
      })}
    </g>
  );
}

function waveHeights(hash: number) {
  const heights: number[] = [];
  let n = hash;
  for (let i = 0; i < 13; i++) {
    n = (Math.imul(n, 1103515245) + 12345) >>> 0;
    heights.push(12 + ((n >>> 16) % 54));
  }
  return heights;
}
