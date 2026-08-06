<script lang="ts">
  import { buildCropPreviewLayout } from "$lib/annotation/crop-preview";
  import type { AnnotationBox } from "$lib/types/domain";

  let {
    imageUrl,
    imageWidth,
    imageHeight,
    xyxyNormalized,
    label,
    previewWidth = 76,
    previewHeight = 57,
  }: {
    imageUrl: string;
    imageWidth: number | null;
    imageHeight: number | null;
    xyxyNormalized: AnnotationBox["xyxyNormalized"];
    label: string;
    previewWidth?: number;
    previewHeight?: number;
  } = $props();

  let naturalSize = $state.raw<{ width: number; height: number } | null>(null);
  let imageFailed = $state(false);
  const resolvedImageWidth = $derived(positiveDimension(imageWidth) ?? naturalSize?.width ?? null);
  const resolvedImageHeight = $derived(positiveDimension(imageHeight) ?? naturalSize?.height ?? null);
  const layout = $derived.by(() => {
    if (resolvedImageWidth === null || resolvedImageHeight === null) return null;
    return buildCropPreviewLayout({
      imageWidth: resolvedImageWidth,
      imageHeight: resolvedImageHeight,
      xyxyNormalized,
      previewWidth,
      previewHeight,
    });
  });

  function handleLoad(event: Event): void {
    if (!(event.currentTarget instanceof HTMLImageElement)) return;
    imageFailed = false;
    naturalSize = {
      width: event.currentTarget.naturalWidth,
      height: event.currentTarget.naturalHeight,
    };
  }

  function positiveDimension(value: number | null): number | null {
    return value !== null && Number.isFinite(value) && value > 0 ? value : null;
  }
</script>

<span
  class="annotation-crop-preview"
  role="img"
  aria-label={label}
  style:width={`${previewWidth}px`}
  style:height={`${previewHeight}px`}
>
  {#if imageFailed}
    <span class="placeholder" aria-hidden="true">—</span>
  {:else if resolvedImageWidth === null || resolvedImageHeight === null}
    <img
      src={imageUrl}
      alt=""
      aria-hidden="true"
      loading="lazy"
      width={imageWidth ?? undefined}
      height={imageHeight ?? undefined}
      onload={handleLoad}
      onerror={() => (imageFailed = true)}
    />
  {:else if layout === null}
    <span class="placeholder" aria-hidden="true">—</span>
  {:else}
    <span
      class="crop"
      style:width={`${layout.cropWidth}px`}
      style:height={`${layout.cropHeight}px`}
      aria-hidden="true"
    >
      <img
        src={imageUrl}
        alt=""
        loading="lazy"
        width={imageWidth ?? undefined}
        height={imageHeight ?? undefined}
        style:width={`${layout.imageWidth}px`}
        style:height={`${layout.imageHeight}px`}
        style:transform={`translate(${layout.offsetX}px, ${layout.offsetY}px)`}
        onload={handleLoad}
        onerror={() => (imageFailed = true)}
      />
    </span>
  {/if}
</span>

<style>
  .annotation-crop-preview {
    box-sizing: border-box;
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border: 1px solid rgb(51 65 85 / 22%);
    border-radius: 6px;
    background: #fff;
  }
  .annotation-crop-preview > img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .crop {
    position: relative;
    display: block;
    flex: 0 0 auto;
    overflow: hidden;
  }
  .crop img {
    position: absolute;
    top: 0;
    left: 0;
    display: block;
    max-width: none;
    transform-origin: top left;
  }
  .placeholder {
    color: #94a3b8;
  }
</style>
