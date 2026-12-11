import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="gate">
      <div className="gate-inner">
        <h1 className="title">Nothing hangs here.</h1>
        <p className="lede">This page doesn’t exist, or the piece was deleted.</p>
        <p>
          <Link href="/closet" className="btn">
            Go to your closet
          </Link>
        </p>
      </div>
    </div>
  );
}
