import Methods.Numbers
namespace CallStudy
namespace BoundaryRules
open Waiting

-- A value can carry a shared obligation. A separately sealed function
-- must discharge the dots in its body. The rule is applied
-- at the enclosing binding, not separately at each inline lambda.
inductive Mode | carry | seal
inductive Result | ready | held | error deriving DecidableEq
def decideAt (kind : Mode) (d : Deps) (offered : List Nat) (n : Nat) : Result :=
  if n ∈ close d offered then .ready else
    match kind with | .carry => .held | .seal => .error

-- Only facts from earlier statements and this whole RHS are admitted.
structure Scope where
  earlier : List Nat
  body : List Nat
  siblings : List Nat
  later : List Nat

def atLet (mode : Mode) (d : Deps) (s : Scope) :=
  decideAt mode d (s.earlier ++ s.body)

theorem sameRhs (mode d s t) (a : s.earlier.Perm t.earlier) (b : s.body.Perm t.body) :
    atLet mode d s = atLet mode d t := by
  funext x
  simp only [atLet,decideAt,Waiting.order d (a.append b)]

theorem missing (p : Needs d x y) (a : y ∉ s.earlier) (b : y ∉ s.body) :
    atLet .seal d s x = .error ∧ atLet .carry d s x = .held := by
  have no : y ∉ close d (s.earlier ++ s.body) :=
    fun h => (by simpa [a,b] using ((finished ..).mp h).1)
  simp [atLet,decideAt,Waiting.held p no]

-- Share a dependent type component, not every neighbour. One use cannot
-- instantiate a held component twice at incompatible rigid types.
def mayGeneralise (ordinary : Bool) (d : Deps) (xs : List Nat) (slot : Nat) :=
  ordinary && (close d xs).contains slot

theorem protectedSlot (p : Needs d x y) (h : y ∉ close d xs) :
    mayGeneralise ordinary d xs x = false := by
  simp [mayGeneralise,Waiting.held p h]

def uses (generalised : Bool) (a b : Nat) := generalised = true ∨ ∃ t, t = a ∧ t = b
theorem singleType (p : Needs d x y) (h : y ∉ close d xs) (ne : a ≠ b) :
    ¬ uses (mayGeneralise ordinary d xs x) a b := by
  simp [uses,protectedSlot p h,ne]

-- 0 a fact about the captured source, 1 a dot, 2 an obligation
-- on its result, 3 an independent neighbour.
def waiting : Deps | 1 => [0] | 2 => [1] | _ => []
def late : Scope := ⟨[],[1,2,3],[],[0]⟩
#guard atLet .seal waiting late 2 == .error
#guard atLet .carry waiting late 2 == .held
#guard atLet .seal waiting ⟨[],[1,2,3],[0],[]⟩ 2 == .error
#guard atLet .seal waiting ⟨[0],[1,2,3],[],[]⟩ 2 == .ready
#guard atLet .seal waiting ⟨[],[2,1,0],[],[]⟩ 2 == .ready
#guard mayGeneralise true waiting late.body 2 == false
#guard mayGeneralise true waiting late.body 3 == true
#guard decideAt .carry waiting (late.body ++ late.later) 2 == .ready

-- A written effect is an obligation checked later. Here both bits
-- stand for the exact call demands (world and expected failure).
abbrev Mark := Bool × Bool
def check (mark : Mark) (actual : Option Mark) : Option Mark := do
  let m ← actual
  if mark = m then some m else none

theorem exactMark (mark out : Mark) (m : Option Mark) :
    check mark m = some out ↔ m = some out ∧ mark = out := by
  cases m <;> simp [check] <;> grind

def bare : Mark := (false,false)
#guard check bare none == none
#guard check bare (some bare) == some bare
#guard check bare (some (true,false)) == none
#guard check bare (some (false,true)) == none

-- events[i] can settle i independently. The window result is learned
-- only after that read. A missing key is different from an open key.
inductive Key | openKey | range | position deriving DecidableEq
def bracket (key : Option Key) := key.map fun k =>
  if k == .range then Key.range else Key.position

def keyAt (d : Deps) (xs : List Nat) (slot : Nat) (k : Key) :=
  if slot ∈ close d xs then some k else none

theorem delayedRead (p : Needs d slot y) (h : y ∉ close d xs) :
    bracket (keyAt d xs slot k) = none := by
  simp [bracket,keyAt,Waiting.held p h]

#guard bracket (some .openKey) == some .position
#guard bracket (keyAt waiting [1,2] 2 .range) == none
#guard bracket (keyAt waiting [1,2,0] 2 .range) == some .range

-- Once a fresh map is complete its element must fit under a stored
-- wrapper. A request outside pick is a different, genuine destination.
def pickPrice (xs : List Nat) (target : Option Spine.T) : Option Bool :=
  match Numbers.read true waiting xs 2
    {callbacks := [Timing.Form.arrow .other .slot],body := Timing.num 2,target} with
  | .pending _ => none
  | .reject => some false
  | .fixed t => some (decide (Spine.fits true t 3))

#guard pickPrice [1,2] none == none
#guard pickPrice [0,1,2] none == some false
#guard pickPrice [2,1,0] none == some false
#guard pickPrice [2,1,0] (some 3) == some true

def cycle : Deps | 0 => [2] | 1 => [0] | 2 => [1] | _ => []
#guard close cycle [0,1,2] == []
end BoundaryRules
end CallStudy
