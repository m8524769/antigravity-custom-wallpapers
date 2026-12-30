import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useT } from '@/lib/i18n';

interface DeleteConfirmDialogProps {
  open: boolean;
  thumbSrc: string;
  deleting: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

export function DeleteConfirmDialog({
  open,
  thumbSrc,
  deleting,
  onOpenChange,
  onConfirm,
}: DeleteConfirmDialogProps) {
  const t = useT();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!deleting) onOpenChange(next);
      }}
    >
      <DialogContent
        className="flex max-h-[calc(100dvh-24px)] flex-col gap-0 overflow-hidden p-0 overscroll-contain sm:max-w-[420px]"
        showCloseButton={!deleting}
        onInteractOutside={(e) => {
          if (deleting) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (deleting) e.preventDefault();
        }}
      >
        <DialogHeader className="border-b px-5 py-4 pr-11 text-left">
          <DialogTitle>{t.deleteDialog.title}</DialogTitle>
          <DialogDescription>{t.deleteDialog.description}</DialogDescription>
        </DialogHeader>

        <div className="p-5">
          {thumbSrc && (
            <div className="aspect-video overflow-hidden rounded-lg border bg-card">
              <img src={thumbSrc} alt="" className="block h-full w-full object-cover" />
            </div>
          )}
        </div>

        <DialogFooter className="border-t px-5 py-3.5 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={deleting}
            onClick={() => onOpenChange(false)}
          >
            {t.common.cancel}
          </Button>
          <Button type="button" variant="destructive" disabled={deleting} onClick={onConfirm}>
            {deleting ? t.deleteDialog.deleting : t.deleteDialog.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
