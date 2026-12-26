import Matching.Execution.Patterns

namespace Ordered
variable {V S E R : Type}

-- Direct source semantics. No keys, decision tree, cache or trace filter.
-- A normal result of none is the only form of rejection.
abbrev Attempt (V : Type) := Outcome (Option (Env V))

def tryPat (w : World V) (x : V) (env : Env V) : Pat V → Attempt V
  | .wild => .done (some env)
  | .bind n => .done (some ((n,x)::env))
  | .test pred => Views.thenDo (pred x) fun b => .done (if b then some env else none)
  | .slot i p =>
    match w.select i x with
    | some z => tryPat w z env p
    | none => .done none
  | .via i p => Views.thenDo (w.view i x) fun z => tryPat w z env p
  | .both a b =>
    Views.thenDo (tryPat w x env a) fun hit =>
      match hit with
      | some e => tryPat w x e b
      | none => .done none
  | .alt a b =>
    Views.thenDo (tryPat w x env a) fun hit =>
      match hit with
      | some e => .done (some e)
      | none => tryPat w x env b

def resume (s : S) (t : Attempt V) (yes : Env V → Action S E R)
    (no : Action S E R) : Action S E R :=
  match t with
  | .done (some env) => yes env
  | .done none => no
  | .fault i => ⟨[],s,.fault i⟩
  | .diverges => ⟨[],s,.diverges⟩

def sequence (xs : List E) (a : Action S E R) : Action S E R :=
  {a with events := xs ++ a.events}

def runGuard (a : Arm V S E R) (env : Env V) (s : S)
    (next : S → Action S E R) : Action S E R :=
  let g := a.guard env s
  match g.result with
  | .ok true => sequence g.events (a.body env g.state)
  | .ok false => sequence g.events (next g.state)
  | .expected i => ⟨g.events,g.state,.expected i⟩
  | .fault i => ⟨g.events,g.state,.fault i⟩
  | .diverges => ⟨g.events,g.state,.diverges⟩

def source (w : World V) (last : S → Action S E R) : List (Arm V S E R) → S → Action S E R
  | [],s => last s
  | a::as,s =>
    resume s (tryPat w w.root [] a.pat)
      (fun env => runGuard a env s (source w last as)) (source w last as s)

theorem lowerCorrect (w : World V) (s : S) (p : Pat V) (path : Path) (x : V)
    (env : Env V) (yes : Env V → Plan V S E R) (no : Plan V S E R) :
    observe (direct w (lower w s p path x env yes no)) =
    resume s (tryPat w x env p) (fun e => observe (direct w (yes e))) (observe (direct w no)) := by
  induction p generalizing path x env yes no with
  | wild | bind => rfl
  | test pred =>
    cases h : pred x with
    | done b => cases b <;> simp only [tryPat,lower,h,Views.thenDo] <;> rfl
    | _ => simp only [tryPat,lower,h,Views.thenDo]; rfl
  | slot i p ih =>
    cases h : w.select i x with
    | none => simp only [tryPat,lower,h]; rfl
    | some y => simp only [tryPat,lower,h]; exact ih ..
  | via i p ih =>
    cases h : w.view i x with
    | done y =>
      simp only [tryPat,lower,direct,h,Views.thenDo]
      exact ih (.via i::path) y env yes no
    | _ => simp only [tryPat,lower,direct,h,Views.thenDo]; rfl
  | both a b ia ib | alt a b ia ib =>
    simp only [lower,ia,ib,tryPat]
    cases tryPat w x env a with
    | done res => cases res <;> rfl
    | _ => rfl

theorem observeEmit (xs : List E) (r : Report S E R) :
    observe (emit xs r) = sequence xs (observe r) := by
  induction xs with
  | nil => rfl
  | cons e es ih =>
    have ev := congrArg Action.events ih
    exact congrArg (fun t => Action.mk (e::t) r.state r.result) ev

theorem finishCorrect (w : World V) (a : Action S E R) :
    observe (direct w (finish a)) = a := by
  simp only [finish,direct,observeEmit]
  simp [sequence,observe,external]

theorem guardCorrect (w : World V) (a : Arm V S E R) (env : Env V) (s : S)
    (next : S → Plan V S E R) :
    observe (direct w (afterMatch a env s next)) =
    runGuard a env s (fun u => observe (direct w (next u))) := by
  simp only [afterMatch,runGuard,direct,observeEmit]
  cases (a.guard env s).result with
  | ok b => cases b <;> simp [finishCorrect]
  | _ => simp [sequence,direct,observe,external]

theorem orderedCorrect (w : World V) (last : S → Action S E R)
    (as : List (Arm V S E R)) (s : S) :
    observe (direct w (compile w last as s)) = source w last as s := by
  induction as generalizing s with
  | nil => exact finishCorrect ..
  | cons a as ih =>
    simp only [compile,lowerCorrect,guardCorrect,ih,source]

def execute (w : World V) (last : S → Action S E R) (as : List (Arm V S E R))
    (s : S) := cached w (compile w last as s) []

-- End-to-end, arbitrary patterns and effectful guards, starting with a
-- freshly evaluated subject and an empty cache for this match.
theorem correct (w : World V) (last : S → Action S E R)
    (as : List (Arm V S E R)) (s : S) :
    observe (execute w last as s) = source w last as s := by
  rw [execute,matchSimulation,onceObserve,orderedCorrect]

theorem atMostOnce (w : World V) (last : S → Action S E R)
    (as : List (Arm V S E R)) (s : S) :
    (calls (execute w last as s).events).Nodup := by
  rw [execute,matchSimulation]
  exact unique [] _

theorem exactlyReached (w : World V) (last : S → Action S E R)
    (as : List (Arm V S E R)) (s : S) (k : Key) :
    k ∈ calls (execute w last as s).events ↔
    k ∈ calls (direct w (compile w last as s)).events := by
  rw [execute,matchSimulation]
  simp [once,firstMem]

end Ordered
