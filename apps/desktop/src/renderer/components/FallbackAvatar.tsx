import type { CompanionAnimation } from "@screen-buddy/shared";

interface FallbackAvatarProps {
  animation: CompanionAnimation;
  live2dModelJsonPath: string | null;
}

export function FallbackAvatar({
  animation,
  live2dModelJsonPath,
}: FallbackAvatarProps) {
  return (
    <div className={`avatar-shell animation-${animation}`}>
      <div className="avatar-halo" />
      <div className="avatar-body">
        <div className="avatar-face">
          <span className="eye left" />
          <span className="eye right" />
          <span className="mouth" />
        </div>
      </div>
      <div className="avatar-badge">
        {live2dModelJsonPath ? "Live2D path detected" : "Live2D-ready fallback avatar"}
      </div>
    </div>
  );
}
