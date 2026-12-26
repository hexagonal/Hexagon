import Matching.Views

/- A finite decision tree with variable branching. Computations in nodes may
   fault or diverge. The tree is ordered, and an unchosen continuation is
   never demanded. Values have no decidable equality requirement. -/
namespace Ordered
inductive Step where
  | slot (selector : Nat)
  | via (resolved : Nat)
  deriving DecidableEq, Repr
abbrev Path := List Step -- most recent edge first
structure Key where
  pos : Path
  id : Nat
  deriving DecidableEq, Repr
def Key.down (k : Key) : Path := .via k.id :: k.pos

structure World (V : Type) where
  root : V
  select : Nat → V → Option V
  view : Nat → V → Outcome V

variable {V S E R : Type}
def success : Outcome V → Option V
  | .done v => some v
  | _ => none

-- Logical interpretation of a stable position. This is used only in
-- proofs. Neither evaluator walks the path to recompute its subject.
def locate (w : World V) : Path → Option V
  | [] => some w.root
  | .slot s :: p => (locate w p).bind (w.select s)
  | .via i :: p => (locate w p).bind fun x => success (w.view i x)

inductive Exit (A : Type) where
  | ok (x : A)
  | expected (tag : Nat)
  | fault (tag : Nat)
  | diverges
  deriving DecidableEq, Repr

-- A reached guard or body has an ordered trace, final state and outcome.
-- Fault and exception labels stand for the entire observable payload.
structure Action (S E A : Type) where
  events : List E
  state : S
  result : Exit A
  deriving DecidableEq, Repr

inductive Event (E : Type) where
  | effect (e : E)
  | force (key : Key)
  deriving DecidableEq, Repr
abbrev Report (S E R : Type) := Action S (Event E) R

def tag (k : Key) (r : Report S E R) : Report S E R :=
  {r with events := .force k :: r.events}
def emit (xs : List E) (r : Report S E R) : Report S E R :=
  {r with events := xs.map Event.effect ++ r.events}

inductive Plan (V S E R : Type) where
  | stop (s : S) (out : Exit R)
  | log (es : List E) (next : Plan V S E R)
  | ask (key : Key) (subject : V) (s : S) (next : V → Plan V S E R)

-- The invariant need only hold on reachable branches.
def Valid (w : World V) : Plan V S E R → Prop
  | .stop .. => True
  | .log _ p => Valid w p
  | .ask k x _ next =>
    locate w k.pos = some x ∧ ∀ y, w.view k.id x = .done y → Valid w (next y)

-- The reference records every request. There is no lookup or reuse.
def direct (w : World V) : Plan V S E R → Report S E R
  | .stop s out => ⟨[],s,out⟩
  | .log es p => emit es (direct w p)
  | .ask k x s next => tag k (match w.view k.id x with
    | .done y => direct w (next y)
    | .fault i => ⟨[],s,.fault i⟩
    | .diverges => ⟨[],s,.diverges⟩)

abbrev Cache (V : Type) := List (Key × V)
def get (k : Key) : Cache V → Option V
  | [] => none
  | (j,v) :: c => if k = j then some v else get k c

-- Only successful results enter the match-local cache. A hit does not
-- evaluate w.view, even when an earlier guard changed the state.
def cached (w : World V) : Plan V S E R → Cache V → Report S E R
  | .stop s out, _ => ⟨[],s,out⟩
  | .log es p, c => emit es (cached w p c)
  | .ask k x s next, c =>
    match get k c with
    | some y => cached w (next y) c
    | none => tag k (match w.view k.id x with
      | .done y => cached w (next y) ((k,y)::c)
      | .fault i => ⟨[],s,.fault i⟩
      | .diverges => ⟨[],s,.diverges⟩)

def Sound (w : World V) (c : Cache V) : Prop :=
  ∀ k y, get k c = some y → locate w k.down = some y

theorem emptySound (w : World V) : Sound w [] := by
  intro k y h
  simp [get] at h

theorem install {w : World V} {c : Cache V} {k : Key} {x y : V}
    (good : Sound w c) (pos : locate w k.pos = some x)
    (out : w.view k.id x = .done y) : Sound w ((k,y)::c) := by
  intro j v h
  by_cases e : j = k
  · subst j
    simp [get] at h
    subst v
    simp [Key.down, locate, pos, out, success]
  · exact good j v (by simpa [get,e] using h)

theorem hit {w : World V} {c : Cache V} {k : Key} {x y : V}
    (good : Sound w c) (pos : locate w k.pos = some x)
    (found : get k c = some y) : w.view k.id x = .done y := by
  have a := good k y found
  cases h : w.view k.id x <;> simp [Key.down, locate, pos, h, success] at a
  exact congrArg Outcome.done a

end Ordered
