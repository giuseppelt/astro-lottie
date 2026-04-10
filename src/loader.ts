import type { AnimationItem, LottiePlayer } from "lottie-web";
import type { LottieAnimation, LottieAnimationConfig, ReplayTrigger } from "./types";




const DEFAULT: Partial<LottieAnimationConfig> = {
    player: "light",
    loop: true,
    autoplay: "visible",
    visibleThreshold: 0,
};


let loadedPlayerType: LottieAnimationConfig["player"] | undefined;
let lottie: LottiePlayer | undefined;
let observer: IntersectionObserver | undefined;

// store the animation json data, map url -> data
const animationDataMap = new Map<string, string>();

// store the current-page animations
const animations: LottieAnimation[] = [];

interface PlayCountState {
    plays: number
    initialPlaysComplete: boolean
    isPlaying: boolean
    replayTriggers: ReplayTrigger[]
    cleanupHandlers: (() => void)[]
}
const playCountStates = new Map<string, PlayCountState>();

const validTriggers = new Set<ReplayTrigger>(["hover", "click", "visible"]);

function getReplayTriggers(config: LottieAnimationConfig): ReplayTrigger[] {
    const raw = config.replayOn || "hover";
    return raw.split(/\s+/).filter((t): t is ReplayTrigger => validTriggers.has(t as ReplayTrigger));
}

function attachReplayHandlers(animation: LottieAnimation & { isLoaded: true }, state: PlayCountState) {
    const replay = () => {
        if (state.isPlaying) return;
        state.plays = 0;
        state.isPlaying = true;
        animation.player.goToAndPlay(0, true);
    };

    if (state.replayTriggers.includes("hover")) {
        animation.container.addEventListener("mouseenter", replay);
        state.cleanupHandlers.push(() => animation.container.removeEventListener("mouseenter", replay));
    }

    if (state.replayTriggers.includes("click")) {
        animation.container.addEventListener("click", replay);
        state.cleanupHandlers.push(() => animation.container.removeEventListener("click", replay));
    }

    // "visible" replay is handled by the IntersectionObserver
}


async function setupLottie() {
    const containers = getContainers();

    // clear previous-run resources
    // this happens when view-transition is enabled, from the 2nd navigation
    cleanUp({ keepContainers: containers.map(x => x[0]) });

    // if no lottie animation, stop
    if (containers.length === 0) {
        return;
    }

    const isFull = containers.some(([, config]) => config.player === "full");
    const lottie = await loadLottie(isFull ? "full" : "light");

    // if no lottie player available, stop
    if (!lottie) {
        return;
    }

    await loadAnimationData(containers.map(([, config]) => config.src));

    // play animations
    for (const [container, config] of containers) {
        // if already present for previous transitions, skip setup
        if (animations.some(x => x.container === container)) {
            continue;
        }

        const id = config.id || `A${Math.random().toFixed(6).substring(2)}`;

        const animationData = animationDataMap.get(config.src);
        if (!animationData) {
            console.debug("Skipped animation(%s) due to missing data", config.src);
            continue;
        }

        const playCount = typeof config.playCount === "number" && config.playCount > 0
            ? config.playCount
            : undefined;

        const player = lottie.loadAnimation({
            container,
            loop: playCount !== undefined ? true : config.loop,
            autoplay: playCount !== undefined || config.autoplay === "visible" ? false : config.autoplay,
            animationData,
            rendererSettings: {
                viewBoxOnly: true,
            },
        });

        const animObj: LottieAnimation = Object.freeze(player
            ? { id, config, container, isLoaded: true as const, player }
            : { id, config, container, isLoaded: false as const, player: undefined }
        );

        animations.push(animObj);

        if (playCount !== undefined && animObj.isLoaded) {
            const state: PlayCountState = {
                plays: 0,
                initialPlaysComplete: false,
                isPlaying: false,
                replayTriggers: getReplayTriggers(config),
                cleanupHandlers: [],
            };
            playCountStates.set(id, state);

            const onLoopComplete = () => {
                state.plays += 1;
                if (state.plays >= (state.initialPlaysComplete ? 1 : playCount)) {
                    animObj.player.stop();
                    state.isPlaying = false;
                    if (!state.initialPlaysComplete) {
                        state.initialPlaysComplete = true;
                        attachReplayHandlers(animObj, state);
                    }
                }
            };
            animObj.player.addEventListener("loopComplete", onLoopComplete);
            state.cleanupHandlers.push(() => animObj.player.removeEventListener("loopComplete", onLoopComplete));
        }
    }

    const toObserve = animations.filter(x => x.isLoaded && (x.config.autoplay === "visible" || (typeof x.config.playCount === "number" && x.config.playCount > 0)));
    if (toObserve.length > 0) {
        // pick the min threshold as the common for all animations
        const threshold = toObserve.reduce((r, x) => Math.max(0, Math.min(x.config.visibleThreshold || 0, r)), 1);
        const containerMap = new Map(toObserve.map(a => [a.container, a]));
        observer = new IntersectionObserver(entries => {
            entries.forEach(x => {
                if (!x.target) return;
                const animation = containerMap.get(x.target as HTMLElement);
                if (animation && animation.isLoaded) {
                    const state = playCountStates.get(animation.id);

                    if (state) {
                        if (x.isIntersecting && x.intersectionRatio >= threshold) {
                            if (state.initialPlaysComplete) {
                                if (state.replayTriggers.includes("visible") && !state.isPlaying) {
                                    state.plays = 0;
                                    state.isPlaying = true;
                                    animation.player.goToAndPlay(0, true);
                                }
                            } else {
                                state.isPlaying = true;
                                animation.player.play();
                            }
                        } else {
                            // Scrolled out: pause (preserves position for resume)
                            if (state.isPlaying) {
                                animation.player.pause();
                                state.isPlaying = false;
                            }
                        }
                    } else {
                        if (x.isIntersecting && x.intersectionRatio >= threshold) {
                            animation.player.play();
                        } else {
                            animation.player.pause();
                        }
                    }
                }
            });
        }, { threshold });

        toObserve.forEach(x => {
            observer!.observe(x.container);
        });
    }

    // raise custom ready event
    document.dispatchEvent(new CustomEvent("astro-lottie-loaded", {
        detail: window.astroLottie!
    }));
}


async function loadLottie(player: LottieAnimationConfig["player"]) {
    // cannot load the full player if the light one is already loaded
    if (loadedPlayerType && loadedPlayerType !== "full" && loadedPlayerType !== player) {
        console.error("Mixed Lottie player type is unsupported. Explicitly set 'full' as player in your LottieComponents")
        return;
    }

    // if already loaded, return in
    if (lottie) {
        return lottie;
    }

    return await (player === "full"
        ? import("lottie-web")
        : import("lottie-web/build/player/lottie_light")
    )
        .then(x => {
            // assign local cache
            lottie = x.default;

            // create global object
            setupGlobal(lottie);

            return lottie;
        })
        .catch(err => {
            console.warn("Cannot load lottie-web script", err);
        });
}

function getContainers() {
    return [...document.querySelectorAll("[data-lottie]")].map(x => {
        try {
            const config = { ...DEFAULT, ...JSON.parse(x.getAttribute("data-lottie-data") || "") } as LottieAnimationConfig;
            return [x, config] as const;
        } catch (err) {
            console.warn("Cannot parse lottie animation data", x, err);
        }
    }).filter(Boolean) as [HTMLElement, LottieAnimationConfig][];
}

function loadAnimationData(sources: string[]) {
    return Promise.all([...new Set(sources)].filter(x => !animationDataMap.has(x))
        .map(async src => {
            const response = await fetch(src).catch(() => { }); // swallow all errors
            if (!response || response.status >= 400) {
                console.warn("Cannot load animation(%s)", src);
                return;
            }

            const data = await response.json().catch(() => { });
            if (!data) {
                console.warn("Cannot load animation(%s)", src);
                return;
            }

            // put into cache
            animationDataMap.set(src, data);
        })
    );
}

function cleanUp({ keepContainers }: { keepContainers: HTMLElement[] }) {
    observer?.disconnect();

    for (let a = 0; a < animations.length; a++) {
        const anim = animations[a];
        if (keepContainers.includes(anim.container)) {
            continue;
        }

        // clean up playCount event handlers
        const state = playCountStates.get(anim.id);
        if (state) {
            state.cleanupHandlers.forEach(fn => fn());
            playCountStates.delete(anim.id);
        }

        lottie!.destroy(anim.id);
        animations.splice(a, 1);
        a--; // reprocess this index
    }
}

function setupGlobal(lottie: LottiePlayer) {
    window.lottie = lottie;
    window.astroLottie = {
        getAllAnimations() {
            return animations.slice();
        },
        getAnimation(key) {
            if (typeof key === "string") {
                return animations.find(x => x.id === key);
            } else if (typeof key === "object") {
                if ("container" in key) {
                    return animations.find(x => x.container === key.container);
                } else if ("elementId" in key) {
                    return animations.find(x => x.container.id === key.elementId);
                }
            }
            throw new Error("Invalid LottieAnimation source: " + key)
        },
    };
}


// delay the first setup
setTimeout(setupLottie, 0);

// support view transition
// skip setup the first time
let isFirstTime = true;
document.addEventListener("astro:page-load", () => {
    if (isFirstTime) {
        isFirstTime = false;
        return;
    }

    setupLottie();
});
