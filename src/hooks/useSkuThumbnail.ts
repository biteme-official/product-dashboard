import { useCpoSync } from '../store/cpoSync';

/**
 * SKU 썸네일은 CPO 전용(2026-11-30) — Product에서는 올리거나 지울 수 없고 CPO thumbnailUrl을 그대로 보여준다.
 * CPO 프로젝트를 아직 못 받았을 때(연결 전 등)만 Product에 남아 있는 imageUrl(useCpoThumbnailSync 미러)로 대신한다.
 * 받은 뒤엔 CPO 값이 비어 있으면 빈 칸 — CPO에서 지운 이미지가 Product에 남지 않게.
 */
export function useSkuThumbnail(skuId: string, fallbackImageUrl?: string): string {
  const cpoProject = useCpoSync((s) => s.cpoProjects[skuId]);
  if (cpoProject) return cpoProject.thumbnailUrl ?? '';
  return fallbackImageUrl ?? '';
}
