import Image from 'next/image';

/** The brand guide requires the reversed mark on dark surfaces. */
export function BrandLogo({
  alt,
  width,
  height,
}: {
  alt: string;
  width: number;
  height: number;
}) {
  return (
    <>
      <Image
        className="dark:hidden"
        src="/brand/kaaryasthan-logo-horizontal-colour.svg"
        alt={alt}
        width={width}
        height={height}
        priority
      />
      <Image
        className="hidden dark:block"
        src="/brand/kaaryasthan-logo-horizontal-reversed.svg"
        alt={alt}
        width={width}
        height={height}
      />
    </>
  );
}
