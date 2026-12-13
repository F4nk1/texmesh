import React, { memo } from 'react';
import classNames from 'classnames';

export interface MaterialIconProps extends React.HTMLAttributes<HTMLSpanElement> {
  type: string;
  accessibilityLabel?: string;
  unfilled?: boolean;
  size?: '2x';
}

export const MaterialIcon = memo(function MaterialIcon({
  type,
  className,
  accessibilityLabel,
  unfilled,
  size,
  ...rest
}: MaterialIconProps) {
  return (
    <>
      <span
        className={classNames('material-symbols', className, {
          [`size-${size}`]: Boolean(size),
          unfilled: Boolean(unfilled),
        })}
        aria-hidden="true"
        translate="no"
        {...rest}
      >
        {type}
      </span>
      {accessibilityLabel && <span className="visually-hidden">{accessibilityLabel}</span>}
    </>
  );
});
