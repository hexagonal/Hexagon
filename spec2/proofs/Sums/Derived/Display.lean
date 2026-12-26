import Sums.Derived.Observations
namespace Reply
open Nominal

-- The front end has resolved names and put the slots in declaration
-- order. Each slot carries the outcome of its own display operation.
-- This describes observations, not eager execution of skipped calls.
structure Slot where
  index : Nat
  name : String
  shown : Answer String

def labelPolicy (named : Bool) (xs : List Slot) := named && xs.length >= 2
def mapOk (f : A → B) : Answer A → Answer B
  | .ok x => .ok (f x)
  | .loops => .loops
  | .fault i => .fault i

def addName (on : Bool) (x : Slot) (v : String) :=
  if on then x.name ++ " = " ++ v else v

def components (on : Bool) (xs : List Slot) : Calls String :=
  xs.map fun s => (s.index, mapOk (addName on s) s.shown)

def shown (name : String) (on : Bool) (xs : List Slot) : Trace String :=
  let (path,answer) := render (components on xs)
  (path, mapOk (display name) answer)

def proposed (name : String) (named : Bool) (xs : List Slot) :=
  shown name (labelPolicy named xs) xs

theorem unary (tag : String) (s : Slot) :
    proposed tag true [s] = proposed tag false [s] := rfl
theorem unnamed (tag : String) (xs : List Slot) :
    proposed tag false xs = shown tag false xs := rfl
theorem several (tag : String) (a b : Slot) (xs : List Slot) :
    proposed tag true (a::b::xs) = shown tag true (a::b::xs) := rfl

-- Erase only the final text, retaining the precise exceptional outcome.
def observe (r : Trace A) : Trace Unit := (r.1, mapOk (fun _ => ()) r.2)
theorem sameVisits (xs : List Slot) (a b : Bool) :
    observe (render (components a xs)) = observe (render (components b xs)) := by
  induction xs with
  | nil => rfl
  | cons x xs ih =>
    rcases x with ⟨i,k,v⟩
    cases v with
    | fault => rfl
    | loops => rfl
    | ok s =>
      have step (on : Bool) :
          observe (render (components on (⟨i,k,.ok s⟩::xs))) =
          ((i :: (observe (render (components on xs))).1),
           (observe (render (components on xs))).2) := by
        rw [show components on (⟨i,k,.ok s⟩::xs) =
          (i,.ok (addName on ⟨i,k,.ok s⟩ s))::components on xs from rfl]
        simp only [render,observe]
        cases (render (components on xs)).2 <;> rfl
      rw [step,step,ih]

theorem finalText (tag : String) (on : Bool) (xs : List Slot) :
    observe (shown tag on xs) = observe (render (components on xs)) := by
  unfold shown
  cases h : render (components on xs) with
  | mk path answer => cases answer <;> rfl

theorem onlyText (tag : String) (named : Bool) (xs : List Slot) :
    observe (proposed tag named xs) = observe (shown tag false xs) := by
  unfold proposed; rw [finalText,finalText]; apply sameVisits

def amount : Slot := ⟨1,"cents",.ok "1"⟩
def account : Slot := ⟨2,"account",.ok "9"⟩
def payment (named : Bool) := proposed "Transfer" named [amount,account]

theorem changesValue : payment true ≠ payment false := by decide +kernel
theorem changesBranch :
    ((payment true).2 == .ok "Transfer(1, 9)") = false ∧
    ((payment false).2 == .ok "Transfer(1, 9)") = true := by decide +kernel

#guard payment true == ([1,2],.ok "Transfer(cents = 1, account = 9)")
#guard payment false == ([1,2],.ok "Transfer(1, 9)")
#guard proposed "Some" true [⟨1,"value",.ok "42"⟩] == ([1],.ok "Some(42)")
#guard proposed "Delay" true [⟨1,"minutes",.ok "30"⟩] == ([1],.ok "Delay(30)")
#guard proposed "Rect" true [⟨1,"size",.ok "{height = 3, width = 2}"⟩] ==
  ([1],.ok "Rect({height = 3, width = 2})")
#guard proposed "Ready" false [] == ([],.ok "Ready")
#guard proposed "Confirmed" false [⟨1,"",.ok "()"⟩] == ([1],.ok "Confirmed(())")
#guard proposed "Fail" true [⟨1,"bad",.fault 42⟩,⟨2,"slow",.loops⟩] == ([1],.fault 42)
#guard proposed "Slow" true [⟨1,"slow",.loops⟩,⟨2,"bad",.fault 42⟩] == ([1],.loops)
end Reply
