import { BaseEdge, Position, type EdgeProps } from '@xyflow/react';

/** 端口法线方向：连线离开端口时沿着它走，形成 UE 蓝图那种“先出针脚再拐弯”的曲线。 */
function normal(p: Position | undefined): [number, number] {
  switch (p) {
    case Position.Top:
      return [0, -1];
    case Position.Bottom:
      return [0, 1];
    case Position.Left:
      return [-1, 0];
    default:
      return [1, 0];
  }
}

export default function BlueprintEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  markerEnd,
  interactionWidth = 48,
}: EdgeProps) {
  const [sx, sy] = normal(sourcePosition);
  const [tx, ty] = normal(targetPosition);
  const dist = Math.hypot(targetX - sourceX, targetY - sourceY);
  const offset = Math.max(36, Math.min(180, dist * 0.45));
  const path = `M ${sourceX},${sourceY} C ${sourceX + sx * offset},${sourceY + sy * offset} ${targetX + tx * offset},${targetY + ty * offset} ${targetX},${targetY}`;
  return <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} interactionWidth={interactionWidth} />;
}
