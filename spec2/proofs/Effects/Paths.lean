import Contracts.Domain
namespace Dep.Review

-- Keys denote formal inputs at an invocation, not lexical call sites.
-- The path to the binder is relative to the original declaration.
inductive Origin | capture | localArg deriving DecidableEq
structure Key where
  origin : Origin
  owner : List Nat
  param : Nat
  stage : List Nat
  deriving DecidableEq

variable {n : Nat}
structure Frame (n : Nat) where
  key : Fin n → Key
  slot : Port n

def Frame.read (p : Frame n) (values : Key → Bool) :=
  p.slot.effect.run (fun i => values (p.key i))

-- A finite representation for a resolved header. Missing columns in
-- malformed input must fail, never silently default to pure.
structure Wire where
  fixed : Bool
  cols : List (Key × Bool × Bool)
def emit (p : Frame n) : Wire :=
  ⟨p.slot.effect.base,List.ofFn fun i => (p.key i,p.slot.admits i,p.slot.effect.takes i)⟩
def parse (w : Wire) : Option (Frame n) :=
  if h : w.cols.length = n then
    let c := fun i : Fin n => w.cols[i.val]'(h.symm ▸ i.isLt)
    some ⟨fun i => (c i).1,fun i => (c i).2.1,w.fixed,fun i => (c i).2.2⟩
  else none

theorem frameRound (p : Frame n) : parse (emit p) = some p := by
  simp [parse,emit]

inductive Kind | arg | result | pair | shared | opaqueBox deriving DecidableEq
inductive Tree (A : Type)
  | leaf (a : A)
  | fork (tag : Kind) (l r : Tree A)
def freeze : Tree (Frame n) → Tree Wire
  | .leaf p => .leaf (emit p)
  | .fork tag l r => .fork tag (freeze l) (freeze r)
def thaw : Tree Wire → Option (Tree (Frame n))
  | .leaf p => .leaf <$> parse p
  | .fork tag l r => return .fork tag (← thaw l) (← thaw r)

theorem treeRound (t : Tree (Frame n)) : thaw (freeze t) = some t := by
  induction t with
  | leaf p => simp [freeze,thaw,frameRound]
  | fork tag l r il ir => simp [freeze,thaw,il,ir]

-- Only a defining module can expose the interior of an opaque container.
-- A public selector may retrieve the frame via an exported operation.
inductive Route | left | right deriving DecidableEq
def pick {A : Type} (priv : Bool) : Tree A → List Route → Option A
  | .leaf a,[] => some a
  | .fork tag l r,i::is =>
    if tag == .opaqueBox && !priv then none else
    match i with
    | .left => pick priv l is
    | .right => pick priv r is
  | _,_ => none

theorem selected (priv : Bool) (t : Tree (Frame n)) (path : List Route) :
    (pick priv (freeze t) path).bind parse = pick priv t path := by
  induction t generalizing path with
  | leaf p => cases path <;> simp [pick,freeze,frameRound]
  | fork tag l r il ir =>
    cases path with
    | nil => rfl
    | cons i is =>
      cases i <;> simp only [freeze,pick] <;> split <;> simp [il,ir]

def root : Key := ⟨.capture,[],0,[]⟩
def fresh : Key := ⟨.localArg,[1],0,[]⟩
def delayed : Key := ⟨.localArg,[1],0,[0]⟩
def keyed (a b : Key) (f : Rule 2) : Frame 2 :=
  ⟨fun i => if i == 0 then a else b,allOn,encode f⟩
def mine := keyed root fresh second
def theirs := keyed root fresh first
def box (p : Frame 2) : Tree (Frame 2) := .fork .opaqueBox (.leaf p) (.leaf p)
def unpack (p : Frame 2) : Tree (Frame 2) :=
  .fork .pair (.leaf theirs) (.fork .shared (.leaf p) (.leaf p))

theorem opaqueAccess (p : Frame 2) :
    pick false (freeze (box p)) [.left] = none ∧
    (pick true (freeze (box p)) [.left]).bind parse = some p :=
  ⟨rfl,selected true (box p) [.left]⟩
theorem splitAccess (p : Frame 2) :
    (pick false (freeze (unpack p)) [.right,.left]).bind parse = some p ∧
    (pick false (freeze (unpack p)) [.right,.right]).bind parse = some p :=
  ⟨selected false (unpack p) [.right,.left],selected false (unpack p) [.right,.right]⟩
theorem identity (v : Key → Bool) :
    mine.read v = v fresh ∧ theirs.read v = v root ∧
    (keyed fresh delayed first).read v = v fresh ∧
    (keyed fresh delayed second).read v = v delayed := by
  have a := reconstruct first (by intro x y; rfl)
  have b := reconstruct second (by intro x y; rfl)
  simp only [Frame.read,mine,theirs,keyed,a,b]; exact ⟨rfl,rfl,rfl,rfl⟩

-- Each capture is fixed on creation. Later calls supply fresh values.
def bind (p : Frame 2) (g : Bool) : Port 1 :=
  ⟨fun _ => p.slot.admits 1,encode (fun y : Env 1 =>
    p.slot.effect.run (fun i => if i == 0 then g else y 0))⟩
theorem bound (p : Frame 2) (g : Bool) (y : Env 1) :
    (bind p g).effect.run y = p.slot.effect.run (fun i => if i == 0 then g else y 0) := by
  let a : Fin 2 → Rule 1 := fun i z => if i == 0 then g else z 0
  have h : ∀ i, Additive (a i) := by
    intro i u v
    by_cases e : i = 0 <;> simp [a,e,union]
  exact congrFun (reconstruct _ (subst _ (codeAdd p.slot.effect) a h)) y

theorem separated (g : Bool) :
    sharedOK (bind mine g) own ∧ ¬ sharedOK (bind mine g) (bind theirs g) := by
  cases g <;> decide

-- Require the same resolved schema before comparing by ordinal.
def aligned (p q : Frame n) : Bool :=
  ((List.finRange n).all fun i => p.key i == q.key i) && sharedOK p.slot q.slot

theorem sameInputs (p q : Frame n) (h : aligned p q) (v : Key → Bool)
    (ok : ∀ i, v (q.key i) → q.slot.admits i) :
    p.read v = q.read v ∧ ∀ i, v (p.key i) → p.slot.admits i := by
  simp only [aligned,Bool.and_eq_true,List.all_eq_true,List.mem_finRange,forall_const,
    beq_iff_eq,aliases] at h
  obtain ⟨names,caps,e⟩ := h
  have a : p.key = q.key := funext names
  unfold Frame.read
  rw [a,caps]
  exact ⟨e _ (by rw [caps]; exact ok),ok⟩

theorem bareIndexFails :
    sharedOK mine.slot (keyed root delayed second).slot ∧
    ¬ aligned mine (keyed root delayed second) := by decide

end Dep.Review
