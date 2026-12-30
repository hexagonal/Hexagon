import Methods.Waiting
import Callbacks.Timing
namespace CallStudy
namespace Numbers
open Waiting Timing Spine Closing Construction

-- One already classified local arithmetic position. Unread independent
-- supplies, requests, or destinations must all be accounted for first.
-- An ordinary fallback is provided only when eligible, e.g. whole numeral.
structure Group where
  callbacks : List Timing.Form := []
  bound : Option T := none
  inputs : Parts := []
  body : Parts := []
  requests : Parts := []
  target : Option T := none
  fallback : Option T := none

def finishLocal (g : Group) : Decision :=
  match after g.callbacks g.bound g.inputs g.body g.requests g.target with
  | .pending _ => match g.fallback with
    | some u => .fixed u
    | none => .pending []
  | ans => ans

-- scope = true means an eligible local choice, including a call-owned slot.
-- A head already forced by hard equations is handled before this procedure.
def read (localSlot : Bool) (d : Deps) (xs : List Nat) (atSlot : Nat) (g : Group) :=
  if localSlot ∧ atSlot ∈ close d xs then finishLocal g else Decision.pending []

theorem neverGuess (d xs a g) : read false d xs a g = .pending [] := by simp [read]

theorem blocked (r : Needs d a y) (h : y ∉ close d xs) :
    read scope d xs a g = .pending [] := by simp [read,held r h]

theorem stable (p : xs.Perm ys) (c : g.callbacks.Perm k.callbacks)
    (i : g.inputs.Perm k.inputs) (o : g.body.Perm k.body)
    (u : g.requests.Perm k.requests) (b : g.bound = k.bound)
    (t : g.target = k.target) (f : g.fallback = k.fallback) :
    read scope d xs a g = read scope d ys a k := by
  simp only [read,Waiting.order d p,finishLocal,b,t,f]
  rw [sameOrder _ _ _ _ _ _ _ _ _ _ c i o u]

-- A delayed use of a chosen number can validate or fail, never reselect.
def validate (q : Decision) (added asked : Parts) : Decision :=
  match q with
  | .fixed t => if accepts added t ∧ FinalCalls.meets asked t then q else .reject
  | _ => q

theorem noRetry (v u : T) (added asked) :
    validate (.fixed v) added asked = .fixed u ↔
      v = u ∧ accepts added v ∧ FinalCalls.meets asked v := by
  simp [validate]; split <;> grind

def whole : Group := {fallback := some 0}
def mapNumbers : Group := {whole with callbacks := [report]}
def relay : Group := {callbacks := [Timing.Form.arrow .other .slot,report], body := num 0}
#guard finishLocal whole == .fixed 0
#guard finishLocal mapNumbers == .fixed 0
#guard finishLocal {callbacks := [report]} == .pending []
#guard finishLocal relay == .fixed 0
#guard finishLocal {relay with requests := num 3} == .fixed 0
#guard finishLocal {mapNumbers with requests := num 1} == .fixed 1
#guard finishLocal {mapNumbers with target := some 3} == .fixed 3
#guard finishLocal {mapNumbers with inputs := num 1,requests := num 0} == .reject
#guard read false (fun _ => []) [0] 0 {whole with requests := num 1} == .pending []

-- 0: k, 1: add and its result, 2: completed input for map and x.show().
def chain : Deps | 1 => [0] | 2 => [1] | _ => []
def firstWave := rounds chain [0,1,2] 1
#guard firstWave == [0]
#guard read true chain firstWave 2 mapNumbers == .pending []
#guard read true chain [2,1,0] 2 {mapNumbers with inputs := num 1} == .fixed 1
#guard validate (finishLocal mapNumbers) (num 1) [] == .reject

-- Prematurely defaulting an element on the basis of the first numeral
-- refuses every strictly larger scalar contribution. Waiting accepts it.
theorem tooEarly (t : T) (h : 0 < t) :
    validate (finishLocal mapNumbers) (num t) [] = .reject ∧
    finishLocal {mapNumbers with inputs := num t} = .fixed t := by
  have cases4 : t = 1 ∨ t = 2 ∨ t = 3 := by unfold T at *; omega
  rcases cases4 with rfl|rfl|rfl <;> decide

-- Feedback after a receiver choice versus an independent arithmetic supply.
def foldZero : Group := {whole with callbacks := [cycle]}
#guard validate (finishLocal foldZero) (num 1) [] == .reject
#guard validate (finishLocal foldZero) (num 0) [] == .fixed 0
#guard validate (finishLocal {foldZero with inputs := num 1}) (num 1) [] == .fixed 1
#guard finishLocal {foldZero with body := num 1} == .fixed 1
#guard before [cycle] intBound [] none == .pending []
#guard before [report] intBound [] none == .fixed 1

-- A stored vector cannot silently use the Dec to Rat scalar conversion.
#guard Spine.joinAt true 2 3 == none
#guard Spine.joinAt false 2 3 == some 3
end Numbers
end CallStudy
