# Flowchart domain labels

Generic labels only. Domain-like node text must render in full, without
clipping the last characters and without mid-word wraps of a hostname.

```mermaid
flowchart LR
  SRC["source"] --> MIR["mirrors.tencent.com"] --> DST["registry"]
```

Nearby cases: a shorter hostname, a longer one, a spaced phrase that may
wrap at spaces, and a short label that must not become oversized.

```mermaid
flowchart LR
  EX["example.com"] --> LONG["download.registry.example.org"]
  LONG --> WORDS["long label without dots here"] --> SHORT["ok"]
```
