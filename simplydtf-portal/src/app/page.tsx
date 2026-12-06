import Link from "next/link";

export default function Home() {
  return (
    <div className="space-y-10">
      <section className="py-10 text-center">
        <h1 className="text-4xl font-black tracking-tight sm:text-5xl">
          Custom DTF transfers, <span className="text-brand">ganged your way.</span>
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-zinc-600">
          Upload your art, build your own gang sheet — or let us gang it for you. No payment up front: we review
          every order and email you an invoice.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Link href="/order" className="btn-primary px-6 py-3 text-base">Start an order</Link>
          <Link href="/dashboard" className="btn-secondary px-6 py-3 text-base">Track my orders</Link>
        </div>
      </section>
      <section className="grid gap-4 sm:grid-cols-3">
        {[
          ["1. Upload", "Drag in PNG or PDF files. We check every file so nothing broken gets printed."],
          ["2. Build or hand off", "Arrange pieces on a 22\" sheet yourself, or tick the box and we'll gang it."],
          ["3. Get an invoice", "Submit — no card needed. Your invoice and gang sheet proof follow by email."],
        ].map(([t, d]) => (
          <div key={t} className="card">
            <h2 className="font-bold">{t}</h2>
            <p className="mt-1 text-sm text-zinc-600">{d}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
