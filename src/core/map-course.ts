/**
 * 地図（経度緯度）でなぞった点からコースを作る。
 *
 * 3D の景観は generic（街路・草地・建物・並木）で自動生成される。
 * 河川敷の帯や橋などの目印は付かないが、任意の場所のコースを
 * それらしく走れるようにするためのフォールバックでもある。
 */
import { buildCourse, type Course, type Landmark } from './course';
import type { LatLon } from '../map/mercator';

export interface MapCourseOptions {
  name?: string;
  /** 1km ごとの距離標識を追加する（既定 true）。 */
  kilometerMarks?: boolean;
}

/** 地図上で選んだ点列からコースを生成する。2 地点未満・20m 未満はエラー。 */
export function buildMapCourse(
  points: readonly LatLon[],
  options: MapCourseOptions = {},
): Course {
  if (points.length < 2) {
    throw new Error('地図上で 2 地点以上を選んでください');
  }

  const course = buildCourse({
    id: 'map:custom',
    name: options.name?.trim() || '地図から選んだコース',
    source: 'map',
    runs: [points.map((point) => ({ lat: point.lat, lon: point.lon }))],
    environment: 'generic',
    warnings: ['地図から作成したコースです。周辺の景観は自動生成の簡略表現です'],
  });

  if (options.kilometerMarks !== false && course.totalDistanceM >= 1200) {
    const marks: Landmark[] = [];
    for (let distance = 1000; distance <= course.totalDistanceM - 100; distance += 1000) {
      marks.push({
        distanceM: distance,
        type: 'kilometer',
        name: `${distance / 1000} km`,
        side: 'land',
      });
    }
    if (marks.length > 0) {
      course.landmarks = [...course.landmarks, ...marks].sort(
        (a, b) => a.distanceM - b.distanceM,
      );
    }
  }

  return course;
}
