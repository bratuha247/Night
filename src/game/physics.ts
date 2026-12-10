export interface BoxCollider {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  active: boolean;
  blocksSight?: boolean;
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export function isInsideMansion(x: number, z: number): boolean {
  return x >= -12.2 && x <= 12.2 && z >= -12.2 && z <= 12.2;
}

export function isInsideBasementOrLab(x: number, z: number): boolean {
  return x >= 3.8 && x <= 26.2 && z >= -32.2 && z <= -11.8;
}

export function groundHeightAt(x: number, z: number): number {
  const inMansion = isInsideMansion(x, z);
  const inLab = isInsideBasementOrLab(x, z);
  const inVillage = x >= -26 && x <= -6 && z >= 18 && z <= 36;
  if (inMansion || inLab || inVillage) {
    return 0;
  }
  const wave = Math.sin(x * 0.08) * Math.cos(z * 0.08) * 0.24;
  const distFromCenter = Math.hypot(x, z);
  const cliffRise = distFromCenter > 42 ? (distFromCenter - 42) * 0.14 : 0;
  return Math.max(-0.12, wave + cliffRise);
}

export function ceilingHeightAt(x: number, z: number): number {
  if (isInsideMansion(x, z) || isInsideBasementOrLab(x, z)) {
    return 3.12;
  }
  return Infinity;
}

export function resolveCircleWallCollisions(
  pos: Vec3Like,
  radius: number,
  colliders: BoxCollider[],
  actorMinY = 0,
  actorMaxY = 1.7,
): void {
  // Run 2 relaxation passes so corner contacts slide smoothly without snagging
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c.active) continue;
      if (actorMaxY <= c.minY || actorMinY >= c.maxY) continue;

      const closestX = Math.max(c.minX, Math.min(pos.x, c.maxX));
      const closestZ = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = radius - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          const leftPen = pos.x - c.minX;
          const rightPen = c.maxX - pos.x;
          const topPen = pos.z - c.minZ;
          const botPen = c.maxZ - pos.z;
          const minPen = Math.min(leftPen, rightPen, topPen, botPen);
          if (minPen === leftPen) pos.x = c.minX - radius;
          else if (minPen === rightPen) pos.x = c.maxX + radius;
          else if (minPen === topPen) pos.z = c.minZ - radius;
          else pos.z = c.maxZ + radius;
        }
      }
    }
  }
}

export function movePlayerCapsule(
  pos: Vec3Like,
  deltaX: number,
  deltaZ: number,
  radius: number,
  capsuleHeight: number,
  colliders: BoxCollider[],
  worldLimit = 43.2,
): void {
  const totalDist = Math.hypot(deltaX, deltaZ);
  const maxStep = 0.14;
  const steps = Math.max(1, Math.ceil(totalDist / maxStep));
  const stepX = deltaX / steps;
  const stepZ = deltaZ / steps;

  for (let s = 0; s < steps; s++) {
    pos.x += stepX;
    pos.z += stepZ;
    clampWorldBounds(pos, worldLimit);
    resolveCircleWallCollisions(
      pos,
      radius,
      colliders,
      pos.y + 0.05,
      pos.y + capsuleHeight,
    );
    clampWorldBounds(pos, worldLimit);
  }

  const floorY = groundHeightAt(pos.x, pos.z);
  if (pos.y < floorY) {
    pos.y = floorY;
  }
  const ceilY = ceilingHeightAt(pos.x, pos.z);
  if (pos.y + capsuleHeight > ceilY) {
    pos.y = Math.max(floorY, ceilY - capsuleHeight);
  }
}

export function clampCameraFromWalls(
  camPos: Vec3Like,
  colliders: BoxCollider[],
  minWallClearance = 0.28,
): void {
  resolveCircleWallCollisions(
    camPos,
    minWallClearance,
    colliders,
    camPos.y - 0.18,
    camPos.y + 0.18,
  );
  const ceilY = ceilingHeightAt(camPos.x, camPos.z);
  if (camPos.y > ceilY - 0.2) {
    camPos.y = ceilY - 0.2;
  }
  const floorY = groundHeightAt(camPos.x, camPos.z);
  if (camPos.y < floorY + 0.22) {
    camPos.y = floorY + 0.22;
  }
}

export function segmentIntersectsAABB(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  box: BoxCollider,
): boolean {
  let tmin = 0;
  let tmax = 1;

  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;

  const axes: [number, number, number, number][] = [
    [ax, dx, box.minX, box.maxX],
    [ay, dy, box.minY, box.maxY],
    [az, dz, box.minZ, box.maxZ],
  ];

  for (let i = 0; i < 3; i++) {
    const [origin, dir, bmin, bmax] = axes[i];
    if (Math.abs(dir) < 1e-6) {
      if (origin < bmin || origin > bmax) return false;
    } else {
      let t1 = (bmin - origin) / dir;
      let t2 = (bmax - origin) / dir;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
  }
  return true;
}

export function hasLineOfSight(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  colliders: BoxCollider[],
): boolean {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c.active || c.blocksSight === false) continue;
    if (segmentIntersectsAABB(ax, ay, az, bx, by, bz, c)) {
      return false;
    }
  }
  return true;
}

export function clampWorldBounds(pos: Vec3Like, limit = 43.2): void {
  if (pos.x < -limit) pos.x = -limit;
  if (pos.x > limit) pos.x = limit;
  if (pos.z < -limit) pos.z = -limit;
  if (pos.z > limit) pos.z = limit;
}
