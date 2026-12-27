/** Sucht nach neuen Versionen und installiert sie auf Knopfdruck. */

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
interface Found { version: string; current: string; notes: string }

type Result = "neu" | "aktuell" | "fehler";

const EVERY_MS = 4 * 60 * 60_000;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function watchUpdates(invoke: Invoke) {
  const button = $<HTMLButtonElement>("update");
  const dialog = $<HTMLDialogElement>("updatefenster");
  const start = $<HTMLButtonElement>("updatestart");
  const later = $<HTMLButtonElement>("updatespaeter");
  const status = $("updatestatus");
  let busy = false;

  const check = async (): Promise<Result> => {
    if (busy) return "neu";
    try {
      const found = await invoke<Found | null>("update_check");
      button.hidden = !found;
      if (!found) return "aktuell";
      button.textContent = `Update auf ${found.version}`;
      $("updatetitel").textContent = `Version ${found.version} ist da`;
      $("updatetext").textContent = found.notes || `Du hast gerade Version ${found.current}.`;
      return "neu";
    } catch (e) {
      console.warn("Update-Suche:", e); // Ohne Netz ist das normal, beim nächsten Mal wieder.
      return "fehler";
    }
  };

  const open = () => {
    if (!busy) status.textContent = "Deine Musik läuft weiter. Die App schließt sich kurz und öffnet sich neu.";
    dialog.showModal();
  };
  button.onclick = open;
  dialog.addEventListener("cancel", (e) => busy && e.preventDefault());
  start.onclick = async () => {
    busy = start.disabled = later.disabled = true;
    status.textContent = "Wird geladen …";
    try {
      const { Channel } = await import("@tauri-apps/api/core");
      const progress = new Channel<number>();
      progress.onmessage = (p) => (status.textContent = p < 100 ? `Wird geladen: ${p} %` : "Wird installiert …");
      await invoke("update_install", { progress });
    } catch (e) {
      status.textContent = `Das hat nicht geklappt: ${(e as Error).message}`;
    } finally {
      busy = start.disabled = later.disabled = false;
    }
  };

  let timer = 0;
  const auto = (on: boolean) => {
    clearInterval(timer);
    if (!on) return;
    void check();
    timer = window.setInterval(check, EVERY_MS);
  };
  return { check, open, auto };
}
