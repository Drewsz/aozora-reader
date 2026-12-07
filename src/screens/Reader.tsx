// OWNER: reader agent.
export default function Reader({ workId }: { workId: string }) {
  return <main className="reader">{workId}</main>;
}
