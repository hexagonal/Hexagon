import Matching.Execution.Source
namespace Demands
open Ordered

-- A declared view returning Outcome(Unit,Never) can return Success,
-- fault, or diverge. Tag 1 is Failure. It has no successful payload.
inductive Result where
  | success | fault | loop
def world (r : Result) : World Nat where
  root := 0
  select tag _ := if tag == 0 then some 0 else none
  view _ _ := match r with
    | .success => .done 0
    | .fault => .fault 19
    | .loop => .diverges

abbrev A := Arm Nat Nat Nat Nat
def arm (p : Pat Nat) (n : Nat) : A :=
  ⟨p,fun _ s => ⟨[],s,.ok true⟩,fun _ s => ⟨[n],s,.ok n⟩⟩
def fallback (s : Nat) : Action Nat Nat Nat := ⟨[8],s,.ok 8⟩
def impossible := arm (.via 0 (.slot 1 .wild)) 1
def other := arm .wild 2
def go (r : Result) (arms : List A) := observe (execute (world r) fallback arms 0)

theorem guard_never_reached (r : Result) (e : Env Nat) :
    tryPat (world r) 0 [] impossible.pat ≠ .done (some e) := by
  cases r <;> simp [tryPat,impossible,arm,world,Views.thenDo]

theorem cannot_skip :
    go .success [impossible,other] = ⟨[2],0,.ok 2⟩ ∧
    go .fault [impossible,other] = ⟨[],0,.fault 19⟩ ∧
    go .loop [impossible,other] = ⟨[],0,.diverges⟩ ∧
    go .fault [other] = ⟨[2],0,.ok 2⟩ := by decide

-- Two matched alternatives at different positions would bind 0 then 1.
-- Expanding the alternatives into two full guarded arms changes the answer.
def both : World Nat where
  root := 3
  select i _ := some i
  view _ x := .done x
def lhs : Pat Nat := .slot 0 (.bind 0)
def rhs : Pat Nat := .slot 1 (.bind 0)
def guarded (p : Pat Nat) : A :=
  { arm p 7 with guard := fun env s =>
    let x := (env.headD (0,99)).2
    ⟨[x],s+1,.ok (x == 1)⟩ }
def trial (rs : List A) := observe (execute both fallback rs 0)
theorem cannot_duplicate_guard :
    trial [guarded (.alt lhs rhs),other] = ⟨[0,2],1,.ok 2⟩ ∧
    trial [guarded lhs,guarded rhs,other] = ⟨[0,1,7],2,.ok 7⟩ := by decide

end Demands
