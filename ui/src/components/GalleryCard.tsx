import { cn } from 'cn';
import { Moon, Sun, SunMoon, Trash2 } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '#components/ui/tooltip';
import { useT } from '#lib/i18n';
import type { PreviewMode } from '#lib/types';

interface GalleryCardProps {
  src: string;
  isLightActive: boolean;
  isDarkActive: boolean;
  targetMode: PreviewMode;
  deferred?: boolean;
  disabled?: boolean;
  onSelect: () => void;
  onSelectBoth: () => void;
  onRequestDelete: () => void;
}

export function GalleryCard({
  src,
  isLightActive,
  isDarkActive,
  targetMode,
  deferred = false,
  disabled,
  onSelect,
  onSelectBoth,
  onRequestDelete,
}: GalleryCardProps) {
  const t = useT();
  const isTargetActive = targetMode === 'light' ? isLightActive : isDarkActive;
  const isBothActive = isLightActive && isDarkActive;
  const isAnyActive = isLightActive || isDarkActive;
  const badgeTitle = isBothActive
    ? t.card.badgeTitleBoth
    : isLightActive
      ? t.card.badgeTitleLight
      : t.card.badgeTitleDark;

  const card = (
    <div
      className={cn(
        'group relative aspect-video overflow-hidden rounded-xl bg-card transition-shadow',
        deferred && 'pointer-events-auto',
        isTargetActive
          ? 'ring-2 ring-primary ring-offset-2 ring-offset-background shadow-[0_12px_28px_-10px_rgba(0,0,0,0.38)]'
          : 'ring-1 ring-border/70 hover:ring-2 hover:ring-primary/55 hover:shadow-[0_8px_22px_-10px_rgba(0,0,0,0.30)]',
      )}
    >
      <button
        type="button"
        disabled={disabled}
        aria-pressed={isTargetActive}
        aria-label={
          isTargetActive
            ? targetMode === 'light'
              ? t.card.ariaActiveLight
              : t.card.ariaActiveDark
            : targetMode === 'light'
              ? t.card.ariaSelectLight
              : t.card.ariaSelectDark
        }
        onClick={onSelect}
        className="block h-full w-full cursor-pointer border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed"
      >
        <img
          src={src}
          alt=""
          width={640}
          height={360}
          decoding="async"
          loading={deferred ? 'lazy' : undefined}
          className="block h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
        />

        {isAnyActive && (
          <span
            title={badgeTitle}
            aria-hidden="true"
            className={cn(
              'absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold shadow-md ring-1 transition-all duration-150',
              isTargetActive
                ? 'bg-primary text-primary-foreground ring-white/30'
                : 'bg-zinc-900/80 text-white ring-white/25',
            )}
          >
            {isLightActive && <Sun className="size-3.5 stroke-[2.2]" />}
            {isDarkActive && <Moon className="size-3.5 stroke-[2.2]" />}
            <span>
              {isBothActive
                ? t.card.badgeBoth
                : isLightActive
                  ? t.card.badgeLight
                  : t.card.badgeDark}
            </span>
          </span>
        )}
      </button>

      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              disabled={disabled}
              aria-label={t.card.deleteAria}
              onClick={(e) => {
                e.stopPropagation();
                onRequestDelete();
              }}
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-black/65 text-white/90 opacity-0 transition-[opacity,background-color,color] hover:bg-destructive hover:text-white focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring group-hover:opacity-100 data-[state=delayed-open]:opacity-100 data-[state=instant-open]:opacity-100 disabled:pointer-events-none"
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent sideOffset={6}>{t.card.deleteAria}</TooltipContent>
        </Tooltip>

        {!isBothActive && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                disabled={disabled}
                aria-label={t.card.setBothAria}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectBoth();
                }}
                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-black/65 text-white/90 opacity-0 transition-[opacity,background-color,color] hover:bg-primary hover:text-primary-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring group-hover:opacity-100 data-[state=delayed-open]:opacity-100 data-[state=instant-open]:opacity-100 disabled:pointer-events-none"
              >
                <SunMoon className="size-4" aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent sideOffset={6}>{t.card.setBothAria}</TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  );

  if (deferred) {
    return <div className="gallery-card-deferred pointer-events-none -m-1.5 p-1.5">{card}</div>;
  }
  return card;
}
