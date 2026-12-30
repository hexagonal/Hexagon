import Calls.Slot
namespace CallStudy
namespace ArithmeticExamples
open Inheritance Choice Simple Slot
-- Ordinals represent Nat, Int, Dec, Rat. Constraint ids are separate.
abbrev C := Fin 8
def neg : C := 0
def frac : C := 1
def financial : C := 2
def invoice : C := 3
def tag : C := 4
def signedLabel : C := 5
def other : C := 6
def diamond : C := 7
def book : Public 8 :=
  ⟨[(frac,neg),(financial,frac),(invoice,financial),(signedLabel,neg),
    (other,frac),(diamond,financial),(diamond,other)],neg,frac⟩

#guard rank book [neg] == 1
#guard rank book [invoice] == 3
#guard rank book [diamond,financial,other,frac,frac] == 3
#guard rank book [tag] == 0
#guard rank book [tag,signedLabel] == 1
#guard rank book [tag,invoice] == 3
theorem inherited : entails book [invoice] frac := (exactHas ..).mp (by decide)
theorem independent : ¬entails book [tag] frac := by rw [← exactHas]; decide
theorem notConverse : ¬entails book [frac] financial := by rw [← exactHas]; decide

def world (tagNat pay debt : Bool) : World 8 := fun k c =>
  if c == neg then k >= 1
  else if c == frac || c == other then k == 3
  else if c == invoice || c == financial then pay && k == 3
  else if c == diamond then false
  else if c == signedLabel then debt && k == 2
  else k == 2 || (tagNat && k == 0)
def old := world false true true
def larger := world true true true
def baseOnly := world false false true

def localSlot (xs : List Nat) (stored := false) : Graph 1 :=
  ⟨stored,[],fun _ => xs,fun _ => [],fun _ => false⟩
def call (xs : List Nat) (req : Face 8) (w := old) (stored := false) :=
  (check book (localSlot xs stored) (fun _ => req) w).map (· 0)
#guard call [0] [frac] == some 3
#guard call [0] [invoice] == some 3
#guard call [0] [invoice] baseOnly == none
#guard call [0] [financial] baseOnly == none
#guard call [0] [frac] baseOnly == some 3
#guard call [0] [tag] == none
#guard call [0] [tag] larger == some 0
#guard call [2] [tag] == some 2
#guard call [2] [tag] larger == some 2
#guard call [0] [signedLabel] == none
#guard call [2] [signedLabel] == some 2
#guard call [0] [frac,tag] == none
#guard call [0,1] [frac] == some 3
#guard call [1,0] [frac] == some 3
#guard call [1] [frac] == some 3
#guard call [0] [neg] == some 1
#guard call [2] [frac] == some 3
#guard call [2] [frac] old true == none
#guard call [0] [frac] old true == some 3

-- No authority to choose the input of a generic operation just from Frac.
#guard resolve book [invoice] [] == .residual
#guard resolve book [frac] [(true,1),(false,2)] == .pick 3
#guard resolve book [frac] [(true,2),(false,1)] == .reject
#guard resolve book [invoice] [(false,0),(false,1)] == .pick 3

-- One open input asked for Int. A downstream division can widen at
-- its own site. Unifying that division position with the input fails.
def stages : Graph 2 :=
  ⟨false,[(0,1)],fun _ => [],fun i => if i == 0 then [1] else [],fun i => i == 0⟩
#guard (choose book stages (fun i => if i == 1 then [invoice] else [])).map List.ofFn == some [1,3]
#guard (choose book stages (fun _ => [invoice])).isNone
-- Holding an existing fact about the first argument does not pin a
-- distinct parameter when the common signature does not equate them.
def pair : Graph 2 := ⟨false,[],fun _ => [0],fun _ => [],fun _ => false⟩
#guard (choose book pair (fun i => if i == 1 then [invoice] else [])).map List.ofFn == some [0,3]

-- Timing witness. A forwarded call through a fresh body has a distinct
-- inner scalar conversion. A required return edge is checked at the fixed state.
def forwarded (a : Nat) := do
  let outer ← call [a] []
  let inner ← call [outer] [frac]
  return (outer,inner)
def feedback (a : Nat) := (forwarded a).filter fun z => decide (Friendly.view false z.2 z.1)
#guard forwarded 0 == some (0,3)
#guard call [0] [frac] == some 3
#guard (feedback 1).isNone
#guard feedback 3 == some (3,3)
-- A serializer can retain the root together with redundant bases.
theorem wrapper (g : Graph 1) (w : World 8)
    (h : ∀ k, closed book (fun a => w k a = true)) :
    check book g (fun _ => [frac,invoice]) w =
      check book g (fun _ => [invoice]) w :=
  forward book g _ (fun _ => inlineBase book _ _ inherited) w h

-- Counterexample to consulting whatever instances are currently available.
def searchTag (w : World 8) := [0,1,2,3].find? (fun k => w k tag)
theorem added : ∀ k c, old k c → larger k c := by
  intro k c
  simp only [old,larger,world]
  grind
theorem hierarchy (n f d : Bool) (k : Nat) :
    closed book (fun c => world n f d k c = true) := by
  intro a b e
  simp [book] at e
  rcases e with h|h|h|h|h|h|h <;> rcases h with ⟨rfl,rfl⟩ <;>
    simp [world,neg,frac,financial,invoice,signedLabel,other,diamond] <;> grind
theorem changes : searchTag old = some 2 ∧ searchTag larger = some 0 := by decide
end ArithmeticExamples
end CallStudy
