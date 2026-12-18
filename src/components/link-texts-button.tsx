import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  clearSavedLinkCode,
  getSavedLinkCode,
  saveLinkCode,
  syncTextedItems,
} from "@/lib/text-sync";
import type { TrackerMode } from "@/lib/tracker-store";

export function LinkTextsButton({ mode, ready }: { mode: TrackerMode; ready: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [savedCode, setSavedCode] = useState<string | null>(() => getSavedLinkCode());
  const [inputCode, setInputCode] = useState<string>(() => getSavedLinkCode() ?? "");
  const syncedOnLoadRef = useRef(false);

  const runSync = async (code: string) => {
    try {
      const { syncedCount, invalidCode } = await syncTextedItems(mode, code);
      if (invalidCode) {
        clearSavedLinkCode();
        setSavedCode(null);
        toast.error("Link code not found");
        return;
      }
      if (syncedCount > 0) {
        await qc.invalidateQueries();
        toast.success(
          `Added ${syncedCount} ${syncedCount === 1 ? "item" : "items"} from your texts`,
        );
      }
    } catch {
      // Ignore transient network errors on background sync
    }
  };

  useEffect(() => {
    if (!ready || !savedCode || syncedOnLoadRef.current) return;
    syncedOnLoadRef.current = true;
    void runSync(savedCode);
  }, [ready, savedCode]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = inputCode.trim().toUpperCase();
    if (!/^[A-Z2-9]{6}$/.test(normalized)) {
      toast.error("Enter a 6-character link code");
      return;
    }
    saveLinkCode(normalized);
    setSavedCode(normalized);
    setOpen(false);
    await runSync(normalized);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 rounded-lg text-xs">
          <MessageSquare className="size-3.5" />
          {savedCode ? `Linked (${savedCode})` : "Link texts"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Link texts</DialogTitle>
          <DialogDescription>
            Enter the 6-character code from Spotter SMS (text START or LINK to get it).
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave} className="space-y-4">
          <Input
            value={inputCode}
            onChange={(e) => setInputCode(e.target.value.toUpperCase())}
            placeholder="ABC123"
            maxLength={6}
            className="font-mono text-center text-lg uppercase tracking-widest"
          />
          <DialogFooter className="gap-2 sm:gap-0">
            {savedCode && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  clearSavedLinkCode();
                  setSavedCode(null);
                  setInputCode("");
                  setOpen(false);
                }}
              >
                Unlink
              </Button>
            )}
            <Button type="submit">Save &amp; sync</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
