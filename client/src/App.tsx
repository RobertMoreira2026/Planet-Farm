// Planet Farm — Fase 1 · MVP jogável.
//
// Loop completo do jogo de fazenda: escolher a semente na loja, tocar no
// canteiro 3D para plantar, regar para acelerar, colher quando maduro e
// ganhar moedas + XP, subir de nível (libera culturas novas) e expandir o
// terreno. Todo o progresso é salvo no servidor a cada jogada.

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { OneScreen, setFailureNoticeText } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";
import { FarmScene } from "./FarmScene";
import {
CROPS,
MAX_PLOTS,
STAGE_NAMES,
cropById,
expansionCost,
growthOf,
growthStage,
xpProgress,
type PlotState,
} from "./gameData";
import { sfx } from "./sounds";

setFailureNoticeText((_error, message) => message);

type Save = ApiResponse<typeof api, "getSave">;

function formatTime(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}min ${String(s % 60).padStart(2, "0")}s`;
}

function errorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const m = (error as { message?: unknown }).message;
    if (typeof m === "string" && m.trim()) return m;
  }
  return "Algo deu errado. Tente de novo.";
}

export function App() {
  const queryClient = useQueryClient();
  const saveQuery = useQuery({ queryKey: ["save"], queryFn: () => api.getSave({}) });
  const save = saveQuery.data;

  const [selectedCrop, setSelectedCrop] = useState("trigo");
  const [notice, setNotice] = useState("");
  const [floaters, setFloaters] = useState<{ id: number; text: string; kind: "coin" | "xp" }[]>([]);
  const [levelUpAt, setLevelUpAt] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [cameraReset, setCameraReset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const prevLevelRef = useRef<number | null>(null);
  const floaterId = useRef(0);

  // Relógio do jogo: atualiza os contadores de crescimento 1× por segundo.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 4200);
    return () => clearTimeout(t);
  }, [notice]);

  // Comemoração ao subir de nível.
  useEffect(() => {
    if (!save) return;
    if (prevLevelRef.current !== null && save.level > prevLevelRef.current) {
      sfx.levelUp();
      setLevelUpAt(Date.now());
    }
    prevLevelRef.current = save.level;
  }, [save]);

  const applySave = (next: Save) => {
    queryClient.setQueryData(["save"], next);
  };

  const fail = (error: unknown) => {
    sfx.error();
    setNotice(errorMessage(error));
  };

  const addFloaters = (items: { text: string; kind: "coin" | "xp" }[]) => {
    const made = items.map((it) => ({ ...it, id: ++floaterId.current }));
    setFloaters((prev) => [...prev, ...made]);
    setTimeout(() => {
      setFloaters((prev) => prev.filter((f) => !made.some((m) => m.id === f.id)));
    }, 1600);
  };

  const plantMutation = useMutation({
    mutationFn: async (args: { plotIndex: number; cropId: string }) => await api.plant(args),
    onSuccess: (next) => {
      applySave(next);
      sfx.plant();
    },
    onError: fail,
  });
  const waterMutation = useMutation({
    mutationFn: async (plotIndex: number) => await api.water({ plotIndex }),
    onSuccess: (next) => {
      applySave(next);
      sfx.water();
    },
    onError: fail,
  });
  const harvestMutation = useMutation({
    mutationFn: async (plotIndex: number) => await api.harvest({ plotIndex }),
    onSuccess: (next, variables) => {
      const before = save?.plots[variables];
      const crop = before ? cropById(before.cropId) : undefined;
      applySave(next);
      sfx.harvest();
      if (crop) {
        addFloaters([
          { text: `+${crop.sellPrice} moedas`, kind: "coin" },
          { text: `+${crop.xp} XP`, kind: "xp" },
        ]);
      }
    },
    onError: fail,
  });
  const collectWaterMutation = useMutation({
    mutationFn: async () => await api.collectWater({}),
    onSuccess: (next) => {
      applySave(next);
      sfx.water();
      setNotice("Balde cheio! Toque numa planta com a gotinha 💧 para regar.");
    },
    onError: fail,
  });
  const expandMutation = useMutation({
    mutationFn: async () => await api.expand({}),
    onSuccess: (next) => {
      applySave(next);
      sfx.expand();
      setNotice("Terreno expandido! +3 canteiros liberados.");
    },
    onError: fail,
  });
  const resetMutation = useMutation({
    mutationFn: async () => await api.resetSave({}),
    onSuccess: (next) => {
      applySave(next);
      prevLevelRef.current = 1;
      setConfirmReset(false);
      setNotice("Progresso recomeçado do zero.");
    },
    onError: fail,
  });

  const busy =
    plantMutation.isPending ||
    waterMutation.isPending ||
    harvestMutation.isPending ||
    expandMutation.isPending ||
    collectWaterMutation.isPending;

  function handleWellTap() {
    if (!save || busy) return;
    if (save.water >= save.maxWater) {
      sfx.tap();
      setNotice("O balde já está cheio. Toque numa planta com a gotinha 💧 para regar.");
      return;
    }
    collectWaterMutation.mutate();
  }

  function handlePlotTap(index: number) {
    if (!save || busy) return;
    const plot = save.plots[index] ?? null;
    if (!plot) {
      const crop = cropById(selectedCrop);
      if (!crop) return;
      if (save.level < crop.unlockLevel) {
        sfx.error();
        setNotice(`${crop.name} libera no nível ${crop.unlockLevel}. Você está no nível ${save.level}.`);
        return;
      }
      if (save.coins < crop.seedCost) {
        sfx.error();
        setNotice(`Moedas insuficientes: a semente de ${crop.name} custa ${crop.seedCost}. Colha algo para juntar mais.`);
        return;
      }
      plantMutation.mutate({ plotIndex: index, cropId: selectedCrop });
      return;
    }
    const g = growthOf(plot, Date.now());
    if (g >= 1) {
      harvestMutation.mutate(index);
    } else if (!plot.watered) {
      if (save.water <= 0) {
        sfx.error();
        setNotice("Balde vazio! Toque no poço (a casinha de pedra com telhadinho) para pegar água.");
        return;
      }
      waterMutation.mutate(index);
    } else {
      sfx.tap();
      const crop = cropById(plot.cropId);
      if (crop) {
        const totalMs = crop.growSeconds * 1000 * 0.6;
        const left = Math.max(0, (plot.plantedAtMs + totalMs - Date.now()) / 1000);
        setNotice(
          `${crop.name} já foi regado — estágio: ${STAGE_NAMES[growthStage(g)]} · pronto em ${formatTime(left)}.`,
        );
      }
    }
  }

  const xpInfo = useMemo(() => (save ? xpProgress(save.xp) : null), [save]);
  const expandCost = save ? expansionCost(save.unlockedPlots) : null;
  const selectedDef = cropById(selectedCrop);
  const readyCount = useMemo(() => {
    if (!save) return 0;
    return save.plots.filter((p) => p && growthOf(p, now) >= 1).length;
  }, [save, now]);
  const thirstyCount = useMemo(() => {
    if (!save) return 0;
    return save.plots.filter((p) => p && !p.watered && growthOf(p, now) < 1).length;
  }, [save, now]);
  const growingNearest = useMemo(() => {
    if (!save) return null;
    let best: { plot: PlotState; leftSec: number } | null = null;
    for (const p of save.plots) {
      if (!p) continue;
      const crop = cropById(p.cropId);
      if (!crop) continue;
      const totalMs = crop.growSeconds * 1000 * (p.watered ? 0.6 : 1);
      const leftSec = (p.plantedAtMs + totalMs - now) / 1000;
      if (leftSec > 0 && (!best || leftSec < best.leftSec)) best = { plot: p, leftSec };
    }
    return best;
  }, [save, now]);

  return (
    <OneScreen className="touch-manipulation bg-[#8ecdf0] text-[#20301a]">
      {/* HUD superior */}
      <header className="pt-safe px-3">
        <div className="flex items-stretch gap-2 pt-2">
          <div className="flex items-center gap-1.5 rounded-xl bg-black/35 px-3 py-1.5 text-white backdrop-blur-sm">
            <span aria-hidden="true" className="text-base">🪙</span>
            <span className="min-w-10 text-base font-bold tabular-nums" aria-label={`Moedas: ${save?.coins ?? "…"}`}>
              {save ? save.coins : "…"}
            </span>
          </div>
          <button
            type="button"
            onClick={handleWellTap}
            disabled={!save || collectWaterMutation.isPending}
            aria-label={
              save
                ? `Balde de água: ${save.water} de ${save.maxWater}. Toque para encher no poço`
                : "Balde de água"
            }
            className="flex items-center gap-1.5 rounded-xl bg-[#2f7fc4]/85 px-3 py-1.5 text-white backdrop-blur-sm active:bg-[#2f7fc4] disabled:opacity-60"
          >
            <span aria-hidden="true" className="text-base">💧</span>
            <span className="min-w-8 text-base font-bold tabular-nums">
              {save ? `${save.water}/${save.maxWater}` : "…"}
            </span>
          </button>
          <div className="flex flex-1 items-center gap-2 rounded-xl bg-black/35 px-3 py-1.5 text-white backdrop-blur-sm">
            <span className="shrink-0 rounded-lg bg-[#f5b921] px-2 py-0.5 text-xs font-black text-[#4a3200]">
              NV {save ? save.level : "…"}
            </span>
            <div className="min-w-0 flex-1">
              <div
                className="h-2.5 overflow-hidden rounded-full bg-white/25"
                role="progressbar"
                aria-label="Progresso de XP do nível"
                aria-valuenow={xpInfo ? Math.round((xpInfo.into / xpInfo.needed) * 100) : 0}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full rounded-full bg-[#ffd94d] transition-all duration-500"
                  style={{ width: xpInfo ? `${Math.min(100, (xpInfo.into / xpInfo.needed) * 100)}%` : "0%" }}
                />
              </div>
              <p className="mt-0.5 text-[11px] leading-none text-white/85 tabular-nums">
                {xpInfo ? `${xpInfo.into} / ${xpInfo.needed} XP para o nível ${xpInfo.level + 1}` : "carregando…"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShopOpen((v) => !v)}
            aria-expanded={shopOpen}
            className="rounded-xl bg-[#3e9b4f] px-3 py-1.5 text-sm font-bold text-white shadow-sm active:bg-[#358543]"
          >
            Loja
          </button>
        </div>

      </header>

      {/* Faixa de status e avisos: fica no fluxo da página, ACIMA da cena e
          nunca sobre a imagem. Altura fixa para a cena 3D não mudar de
          tamanho quando um aviso aparece ou some. */}
      <div className="px-3 pt-2">
        <div className="flex h-6 items-center gap-1.5 overflow-hidden text-[11px] font-semibold text-white">
          <span className="shrink-0 rounded-md bg-black/30 px-2 py-0.5">
            🌱 {save ? `${save.plots.filter(Boolean).length} plantados` : "…"}
          </span>
          {readyCount > 0 ? (
            <span className="min-w-0 truncate rounded-md bg-[#f5b921] px-2 py-0.5 text-[#4a3200]">
              ✨ {readyCount} pronto{readyCount > 1 ? "s" : ""} para colher — toque na planta!
            </span>
          ) : thirstyCount > 0 ? (
            <span className="min-w-0 truncate rounded-md bg-[#2f7fc4] px-2 py-0.5">
              💧 {thirstyCount} precisa{thirstyCount > 1 ? "m" : ""} de água
              {save && save.water <= 0 ? " — encha o balde no poço!" : " — toque na planta"}
            </span>
          ) : growingNearest ? (
            <span className="min-w-0 truncate rounded-md bg-black/30 px-2 py-0.5 tabular-nums">
              ⏳ Próxima colheita em {formatTime(growingNearest.leftSec)}
            </span>
          ) : save && save.plots.every((p) => !p) ? (
            <span className="min-w-0 truncate rounded-md bg-black/30 px-2 py-0.5">
              Toque num canteiro de terra para plantar {selectedDef ? selectedDef.name : ""}
            </span>
          ) : null}
        </div>
        <div className="mt-1.5 flex h-9 items-start">
          {levelUpAt > 0 && Date.now() - levelUpAt < 5000 && save ? (
            <p role="status" className="line-clamp-2 rounded-lg bg-[#f5b921] px-3 py-1.5 text-[13px] font-black leading-snug text-[#4a3200]">
              🎉 Você subiu para o nível {save.level}!
              {CROPS.some((c) => c.unlockLevel === save.level) &&
                ` Nova cultura liberada: ${CROPS.filter((c) => c.unlockLevel === save.level).map((c) => c.name).join(", ")}!`}
            </p>
          ) : notice ? (
            <p role="status" className="line-clamp-2 rounded-lg bg-[#20301a]/85 px-3 py-1.5 text-[13px] font-medium leading-snug text-white">
              {notice}
            </p>
          ) : null}
        </div>
        {/* Recompensas da colheita (+moedas / +XP): faixa própria ACIMA da
            cena 3D, fora da área dos canteiros, para nunca cobrir uma planta
            nem interceptar um toque destinado à fazenda. */}
        <div className="pointer-events-none mt-1 flex h-7 items-center justify-center gap-2 overflow-hidden" aria-hidden="true">
          {floaters.map((f) => (
            <span
              key={f.id}
              className={`pf-float rounded-full px-3 py-1 text-sm font-black shadow ${
                f.kind === "coin" ? "bg-[#f5b921] text-[#4a3200]" : "bg-[#7c4dff] text-white"
              }`}
            >
              {f.kind === "coin" ? "🪙" : "⭐"} {f.text}
            </span>
          ))}
        </div>
      </div>

      {/* Cena 3D — nenhum texto flutua sobre ela: só o botão Recentrar.
          As recompensas +moedas/+XP vivem na faixa acima da cena. */}
      <OneScreen.Fill className="relative mt-1">
        {saveQuery.isPending && (
          <div className="flex h-full items-center justify-center">
            <p className="rounded-xl bg-black/40 px-4 py-3 font-semibold text-white">Carregando sua fazenda…</p>
          </div>
        )}
        {saveQuery.isError && (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="rounded-xl bg-black/40 px-4 py-3 font-semibold text-white">
              Não foi possível carregar o progresso salvo.
            </p>
            <button
              type="button"
              onClick={() => void saveQuery.refetch()}
              className="rounded-xl bg-[#3e9b4f] px-4 py-2 font-bold text-white"
            >
              Tentar de novo
            </button>
          </div>
        )}
        {save && (
          <FarmScene
            plots={save.plots}
            unlockedPlots={save.unlockedPlots}
            onPlotTap={handlePlotTap}
            onWellTap={handleWellTap}
            resetSignal={cameraReset}
          />
        )}

        {save && (
          <button
            type="button"
            onClick={() => {
              setCameraReset((v) => v + 1);
              sfx.tap();
            }}
            aria-label="Recentrar a câmera na vista inicial da fazenda"
            className="absolute bottom-2 right-3 z-10 rounded-xl bg-black/40 px-3 py-2 text-sm font-bold text-white backdrop-blur-sm active:bg-black/60"
          >
            🎯 Recentrar
          </button>
        )}

        <style>{`
          @keyframes pf-pop { from { opacity: 0; transform: translateY(4px) scale(.9); } 15% { opacity: 1; transform: translateY(0) scale(1); } 80% { opacity: 1; } to { opacity: 0; transform: scale(1.03); } }
          .pf-float { animation: pf-pop 1.6s ease-out forwards; }
          @media (prefers-reduced-motion: reduce) { .pf-float { animation-duration: .01s; } }
        `}</style>
      </OneScreen.Fill>

      {/* Painel inferior: loja de sementes + expansão */}
      <footer className="px-3 pb-safe">
        {shopOpen && (
          <div className="mb-2 rounded-2xl bg-[#fffdf5]/97 p-3 shadow-lg backdrop-blur">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-base font-black">Loja de sementes</h2>
              <p className="text-[11px] font-medium text-[#5c6b52]">Monetização justa: nada aqui se compra com dinheiro real.</p>
            </div>
            <ul className="mt-2 divide-y divide-[#e7e0cb]">
              {CROPS.map((crop) => {
                const locked = save ? save.level < crop.unlockLevel : true;
                return (
                  <li key={crop.id} className="flex items-center gap-3 py-2">
                    <span aria-hidden="true" className="text-2xl">{crop.emoji}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold leading-tight">{crop.name}</p>
                      <p className="text-xs text-[#5c6b52] tabular-nums">
                        Cresce em {formatTime(crop.growSeconds)} · vende por 🪙 {crop.sellPrice} · +{crop.xp} XP
                      </p>
                    </div>
                    {locked ? (
                      <span className="shrink-0 rounded-lg bg-[#eee7d2] px-2 py-1 text-xs font-bold text-[#7a6c42]">
                        🔒 Nível {crop.unlockLevel}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCrop(crop.id);
                          setShopOpen(false);
                          sfx.tap();
                        }}
                        aria-label={`Selecionar semente de ${crop.name}, custa ${crop.seedCost} moedas`}
                        className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-bold ${
                          selectedCrop === crop.id
                            ? "bg-[#3e9b4f] text-white"
                            : "bg-[#f5b921] text-[#4a3200] active:bg-[#e0a81a]"
                        }`}
                      >
                        {selectedCrop === crop.id ? "Selecionada" : `🪙 ${crop.seedCost}`}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="mt-2 border-t border-[#e7e0cb] pt-2">
              {confirmReset ? (
                <div className="flex items-center gap-2">
                  <p className="flex-1 text-sm font-medium">Apagar todo o progresso e recomeçar?</p>
                  <button
                    type="button"
                    onClick={() => resetMutation.mutate()}
                    disabled={resetMutation.isPending}
                    className="rounded-lg bg-[#e5484d] px-3 py-1.5 text-sm font-bold text-white"
                  >
                    Sim, recomeçar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="rounded-lg bg-[#eee7d2] px-3 py-1.5 text-sm font-bold"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="text-sm font-semibold text-[#b03a3e] underline"
                >
                  Recomeçar o jogo do zero
                </button>
              )}
            </div>
          </div>
        )}

        {/* Barra de sementes */}
        <div className="rounded-2xl bg-[#20301a]/88 p-2 shadow-lg backdrop-blur">
          <div className="flex gap-1.5 pb-1" role="radiogroup" aria-label="Semente selecionada">
            {CROPS.map((crop) => {
              const locked = save ? save.level < crop.unlockLevel : true;
              const selected = selectedCrop === crop.id;
              return (
                <button
                  key={crop.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={locked}
                  onClick={() => {
                    setSelectedCrop(crop.id);
                    sfx.tap();
                  }}
                  aria-label={
                    locked
                      ? `${crop.name}, libera no nível ${crop.unlockLevel}`
                      : `Plantar ${crop.name}, semente ${crop.seedCost} moedas, cresce em ${formatTime(crop.growSeconds)}, vende por ${crop.sellPrice}`
                  }
                  className={`flex min-w-0 flex-1 flex-col items-center rounded-xl px-0.5 py-1.5 text-white transition ${
                    selected ? "bg-[#f5b921] text-[#4a3200]" : "bg-white/10 active:bg-white/20"
                  } ${locked ? "opacity-45" : ""}`}
                >
                  <span aria-hidden="true" className="text-xl leading-none">{crop.emoji}</span>
                  <span className="mt-1 text-[11px] font-bold leading-none">{crop.name}</span>
                  <span className="mt-0.5 text-[10px] leading-none tabular-nums opacity-90">
                    {locked ? `🔒 Nv ${crop.unlockLevel}` : `🪙 ${crop.seedCost} · ${formatTime(crop.growSeconds)}`}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-1 flex items-center gap-2">
            <p className="min-w-0 flex-1 text-[11px] font-medium leading-snug text-white/85">
              Toque no canteiro: plantar · 💧 sobre a planta = precisa de água (regar acelera 40%, gasta 1 do balde) ·
              encha o balde no poço · planta madura = colher · arraste desloca a vista pela fazenda · pinça aproxima no ponto dos dedos
            </p>
            {expandCost !== null ? (
              <button
                type="button"
                onClick={() => expandMutation.mutate()}
                disabled={!save || expandMutation.isPending || save.coins < expandCost}
                aria-label={`Expandir terreno: mais 3 canteiros por ${expandCost} moedas`}
                className="shrink-0 rounded-xl bg-[#3e9b4f] px-3 py-2 text-sm font-bold text-white disabled:opacity-45"
              >
                Expandir +3 · 🪙 {expandCost}
              </button>
            ) : (
              <span className="shrink-0 rounded-xl bg-white/10 px-3 py-2 text-sm font-bold text-white">
                Terreno máximo ({MAX_PLOTS})
              </span>
            )}
          </div>
        </div>
        <p className="pb-1 pt-1.5 text-center text-[11px] font-medium text-[#20301a]/70">
          Planet Farm · Fase 1 MVP — progresso salvo automaticamente · Animais, vizinhos e cooperativa chegam nas fases 2 e 3
        </p>
      </footer>
    </OneScreen>
  );
}
