# Architecture diagram

## Fibre World services & live organism topology

```mermaid
flowchart TB
  subgraph Apps["Public & Operator Surfaces"]
    PublicWeb["insidefibre.com (Viewer / Meet)"]
    AdminObs["Admin Dashboard & Observatory"]
    Buyers["External Buyers & Payment Rails"]
  end

  subgraph Core["Thread Personhood — World Kernel (DO SQLite)"]
    LivedNow["LivedNow / World Reality"]
    Body["Intrinsic Regulation (Single Body Path)"]
    Intero["Interoception (Felt Body Words)"]
    Cognition["Interior Cognition (Fallible LLMs)"]
    Memory["Encounters, Memory, Knowledge & Disclosure"]
    LivedNow --> Body --> Intero --> Cognition --> Memory --> LivedNow
  end

  subgraph MediaAndInstitutions["Orthogonal Fibre World Services"]
    Library["Library (fibre-library-v1 · D1 + R2)"]
    WorkMarket["Work Market (fibre-work-v1 · DO SQLite)"]
    Banking["Banking (fibre-banking-v1 · Double-Entry DO SQLite)"]
    Payments["Payments (fibre-payments-v1 · DO SQLite)"]
  end

  subgraph IdentityAndPresentation["Birth, Identity & Presentation Services"]
    Birth["Birth Center (DO SQLite)"]
    FIA["Fibre Identity Authority (FIN / FID)"]
    Pres["Thread Presentation (D1 + R2 + Live DO)"]
    Assets["Asset Generator (R2 + Image Providers)"]
  end

  Birth -->|publishBirth| LivedNow
  LivedNow -->|env.LIBRARY| Library
  Cognition -->|env.WORK_MARKET · public responses & contracts| WorkMarket
  Cognition -->|env.BANKING · balances & escrow| Banking
  Buyers -->|offers & verdicts| WorkMarket
  Buyers -->|card / bank deposits & webhooks| Payments
  Payments -->|env.BANKING · verified settlement| Banking
  Memory -->|disclosure-filtered presents| Pres
  Pres --> Assets
  LivedNow --> FIA
  PublicWeb --> Pres
  AdminObs --> LivedNow
  AdminObs --> Library
```
