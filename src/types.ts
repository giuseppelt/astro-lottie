import type { AnimationItem } from "lottie-web";


export type ReplayTrigger = "hover" | "click" | "visible";

export interface LottieAnimationConfig {
    id?: string
    src: string
    player?: "light" | "full"
    loop?: boolean
    autoplay?: boolean | "visible"
    visibleThreshold?: number
    /**
     * Play the animation a fixed number of times, then stop at frame 0.
     * After the initial sequence completes, the animation can be replayed
     * via the triggers specified in `replayOn`.
     */
    playCount?: number
    /**
     * How to trigger a single replay after `playCount` completes.
     * Space-separated combination of: "hover", "click", "visible".
     * Defaults to "hover" when `playCount` is set.
     */
    replayOn?: ReplayTrigger | `${ReplayTrigger} ${string}`
}

export type LottieAnimation = Readonly<{
    id: string
    config: LottieAnimationConfig
    container: HTMLElement
} & (
        | {
            isLoaded: true
            player: AnimationItem
        }
        | {
            isLoaded: false
            player: undefined
        }
    )>

export type AstroLottie = {
    /**
     * Get a LottieAnimation by the configured id
     */
    getAnimation(id: string): LottieAnimation | undefined

    /**
     * Get a LottieAnimation from the hosting element container
     */
    getAnimation(from: { container: HTMLElement }): LottieAnimation | undefined

    /**
     * Get a LottieAnimation from the hosting element container
     */
    getAnimation(from: { elementId: string }): LottieAnimation | undefined

    /**
     * Get all the LottieAnimation for the current page
     */
    getAllAnimations(): LottieAnimation[]
}
