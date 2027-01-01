export default function Brand() {
  return (
    <a href="/" className="brand" aria-label="GitMemo home">
      <img src="/logo.svg" alt="" className="brand__logo" width={34} height={34} />
      <span className="brand__word">
        GitMemo<span>.</span>
      </span>
    </a>
  )
}
