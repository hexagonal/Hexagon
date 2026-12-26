import Matching.Execution.Sharing

namespace Ordered
variable {V S E R : Type}

-- Slots are resolved selectors, independent of the order they are tested.
-- Multiple fields/constructor arguments use 'both' on the original subject.
-- Binding names are resolved indices. The checker handles type and scope.
abbrev Env (V : Type) := List (Nat × V)
inductive Pat (V : Type) where
  | wild
  | bind (name : Nat)
  | test (pred : V → Outcome Bool)
  | slot (selector : Nat) (p : Pat V)
  | via (id : Nat) (p : Pat V)
  | both (p q : Pat V)
  | alt (p q : Pat V)

structure Arm (V S E R : Type) where
  pat : Pat V
  guard : Env V → S → Action S E Bool
  body : Env V → S → Action S E R

-- Success and mismatch have distinct continuations. Fault and divergence
-- have neither. An alternative starts from the input environment.
def lower (w : World V) (s : S) (p : Pat V) (path : Path) (x : V)
    (env : Env V) (yes : Env V → Plan V S E R) (no : Plan V S E R) : Plan V S E R :=
  match p with
  | .wild => yes env
  | .bind n => yes ((n,x)::env)
  | .test pred =>
    match pred x with
    | .done true => yes env
    | .done false => no
    | .fault i => .stop s (.fault i)
    | .diverges => .stop s .diverges
  | .slot i child =>
    match w.select i x with
    | none => no
    | some z => lower w s child (.slot i::path) z env yes no
  | .via i child =>
    .ask ⟨path,i⟩ x s fun y => lower w s child (.via i::path) y env yes no
  | .both a b =>
    lower w s a path x env (fun env' => lower w s b path x env' yes no) no
  | .alt a b =>
    lower w s a path x env yes (lower w s b path x env yes no)

theorem lowerValid (w : World V) (s : S) (p : Pat V) (path : Path) (x : V)
    (env : Env V) (yes : Env V → Plan V S E R) (no : Plan V S E R)
    (atPos : locate w path = some x)
    (hy : ∀ env', Valid w (yes env')) (hn : Valid w no) :
    Valid w (lower w s p path x env yes no) := by
  induction p generalizing path x env yes no with
  | wild => exact hy env
  | bind n => exact hy _
  | test pred =>
    cases h : pred x with
    | done b => cases b <;> simp [lower,h,hy,hn]
    | _ => simp [lower,h,Valid]
  | slot i p ih =>
    cases h : w.select i x with
    | none => simpa only [lower,h] using hn
    | some z =>
      simp only [lower,h]
      exact ih _ z env yes no (by simp [locate,atPos,h]) hy hn
  | via i p ih =>
    simp only [lower,Valid]
    refine ⟨atPos,fun y h => ih _ y env yes no ?_ hy hn⟩
    simp [locate,atPos,h,success]
  | both a b ia ib =>
    exact ia path x env _ no atPos (fun e => ib path x e yes no atPos hy hn) hn
  | alt a b ia ib =>
    exact ia path x env yes _ atPos hy (ib path x env yes no atPos hy hn)

def finish (a : Action S E R) : Plan V S E R :=
  .log a.events (.stop a.state a.result)

def afterMatch (a : Arm V S E R) (env : Env V) (s : S)
    (next : S → Plan V S E R) : Plan V S E R :=
  let g := a.guard env s
  .log g.events (match g.result with
    | .ok true => finish (a.body env g.state)
    | .ok false => next g.state
    | .expected i => .stop g.state (.expected i)
    | .fault i => .stop g.state (.fault i)
    | .diverges => .stop g.state .diverges)

-- One call to afterMatch per successful arm pattern. A false guard
-- continues at the next arm, never another alternative of this arm.
def compile (w : World V) (last : S → Action S E R) :
    List (Arm V S E R) → S → Plan V S E R
  | [],s => finish (last s)
  | a::as,s =>
    let next := compile w last as
    lower w s a.pat [] w.root [] (fun env => afterMatch a env s next) (next s)

theorem compileValid (w : World V) (last : S → Action S E R)
    (as : List (Arm V S E R)) (s : S) : Valid w (compile w last as s) := by
  induction as generalizing s with
  | nil => exact True.intro
  | cons a as ih =>
    simp only [compile]
    apply lowerValid _ _ _ _ _ _ _ _ rfl _ (ih s)
    intro env
    simp only [afterMatch,Valid]
    cases h : (a.guard env s).result with
    | ok b => cases b <;> simp [finish,Valid,ih]
    | _ => trivial

theorem matchSimulation (w : World V) (last : S → Action S E R)
    (as : List (Arm V S E R)) (s : S) :
    cached w (compile w last as s) [] = once [] (direct w (compile w last as s)) :=
  simulation w _ [] (compileValid ..) (emptySound w)

end Ordered
