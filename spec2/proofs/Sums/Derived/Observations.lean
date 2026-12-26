import Sums.Derived.Order
import Values.Derived
namespace Nominal

-- The path is an observation by the verifier of the calls demanded.
-- It need not be observable as a log in the source language.
inductive Answer (A : Type)
  | ok (x : A)
  | fault (id : Nat)
  | loops
  deriving DecidableEq, Repr
variable {A B : Type}
abbrev Trace (A : Type) := List Nat × Answer A
abbrev Calls (A : Type) := List (Nat × Answer A)
def scan (more : A → Bool) (base : A) : Calls A → Trace A
  | [] => ([],.ok base)
  | (i,v)::vs =>
    match v with
    | .ok a => if more a then
                 let rest := scan more base vs
                 (i::rest.1,rest.2)
               else ([i],v)
    | .fault _ | .loops => ([i],v)

def tagged (x y : Nat) (different : A) (body : Unit → Trace A) : Trace A :=
  if x = y then body () else ([],.ok different)

theorem distinctTagsSkip (x y : Nat) (h : x ≠ y) (different : A) (body : Unit → Trace A) :
    tagged x y different body = ([],.ok different) := by simp [tagged,h]
theorem matchingTags (x : Nat) (different : A) (body : Unit → Trace A) :
    tagged x x different body = body () := by simp [tagged]

def proceeds (more : A → Bool) : Answer A → Bool
  | .ok x => more x
  | _ => false
theorem skippedSuffix (more : A → Bool) (base : A) (before after : Calls A)
    (i : Nat) (v : Answer A) (stop : proceeds more v = false) :
    scan more base (before ++ (i,v)::after) = scan more base (before ++ [(i,v)]) := by
  induction before with
  | nil => cases v <;> simp_all [scan,proceeds]
  | cons p ps ih =>
    rcases p with ⟨n,b⟩
    cases b <;> simp [scan,ih]

theorem visit (more : A → Bool) (base : A) (before after : Calls A)
    (pass : ∀ p ∈ before, proceeds more p.2 = true) :
    scan more base (before ++ after) =
      (before.map Prod.fst ++ (scan more base after).1,(scan more base after).2) := by
  induction before with
  | nil => simp
  | cons p ps ih =>
    rcases p with ⟨n,b⟩
    have h := pass (n,b) (by simp)
    have t : ∀ p ∈ ps, proceeds more p.2 = true := fun p m => pass p (by simp [m])
    cases b <;> simp [scan,proceeds] at h ⊢
    simp [h,ih t]

theorem firstStop (more : A → Bool) (base : A) (before after : Calls A)
    (i : Nat) (v : Answer A) (pass : ∀ p ∈ before, proceeds more p.2 = true)
    (stop : proceeds more v = false) :
    scan more base (before ++ (i,v)::after) = (before.map Prod.fst ++ [i],v) := by
  rw [visit more base before _ pass]
  cases v <;> simp_all [scan,proceeds]

def eqScan := scan (fun x : Bool => x) true
def ordScan := scan (fun x : Ordering => x == .eq) .eq
def results (xs : List A) := xs.map (fun x => (0, Answer.ok x))

theorem normalEq (xs : List Bool) :
    (eqScan (results xs)).2 = .ok (xs.all id) := by
  induction xs with
  | nil => rfl
  | cons b bs ih =>
    cases b <;> simp_all [eqScan,results,scan]

theorem normalOrd (xs : List Ordering) :
    (ordScan (results xs)).2 = .ok (xs.foldr lex .eq) := by
  induction xs with
  | nil => rfl
  | cons b bs ih =>
    cases b <;> simp_all [ordScan,results,scan,lex]

-- Render displayed components in order. A label has no input into
-- positional display. A slot result is a string, not a source literal.
def display (tag : String) (xs : List String) : String :=
  match xs with
  | [] => tag
  | _ => tag ++ "(" ++ String.intercalate ", " xs ++ ")"

def render : Calls String → Trace (List String)
  | [] => ([],.ok [])
  | (i,.fault e)::_ => ([i],.fault e)
  | (i,.loops)::_ => ([i],.loops)
  | (i,.ok s)::xs =>
    let r := render xs
    (i::r.1, match r.2 with
      | .ok ss => .ok (s::ss)
      | .fault e => .fault e
      | .loops => .loops)

theorem allRendered (xs : List (Nat × String)) :
    render (xs.map (fun p => (p.1,.ok p.2))) =
    (xs.map Prod.fst,.ok (xs.map Prod.snd)) := by
  induction xs with
  | nil => rfl
  | cons p xs ih => simp [render,ih]

theorem displayStops (xs : List (Nat × String)) (i e : Nat) (ys : Calls String) :
    render (xs.map (fun p => (p.1,.ok p.2)) ++ (i,.fault e)::ys) =
      (xs.map Prod.fst ++ [i],.fault e) := by
  induction xs with
  | nil => rfl
  | cons p xs ih => simp [render,ih]

theorem rename (tag : String) (xs : List (String × String)) (f : String → String) :
    display tag ((xs.map (fun p => (f p.1,p.2))).map Prod.snd) =
    display tag (xs.map Prod.snd) := by simp [Function.comp_def]

-- Same records complete abstract values. It never delegates to a
-- possibly coarser Eq on the enclosing nominal type.
theorem sameTagAndPayload [DecidableEq A] (a b : Nat) (xs ys : List (Derived.Data A)) :
    Derived.same (.con a xs) (.con b ys) = true ↔ a = b ∧ xs = ys := by
  simp [Derived.exact]

theorem handwritten [DecidableEq A] (eq : Derived.Data A → Derived.Data A → Bool)
    (refl : ∀ x, eq x x = true) (x y : Derived.Data A) (h : Derived.same x y) : eq x y :=
  (Derived.eqDependency eq).mpr refl x y h

#guard eqScan [(0,.ok false),(1,.fault 4)] == ([0],.ok false)
#guard eqScan [(1,.fault 4),(0,.ok false)] == ([1],.fault 4)
#guard ordScan [(0,.ok .eq),(1,.ok .lt),(2,.loops)] == ([0,1],.ok .lt)
#guard ordScan [(0,.ok .eq),(1,.loops),(2,.ok .lt)] == ([0,1],.loops)
#guard render [(0,.ok "a"),(1,.loops),(2,.fault 4)] == ([0,1],.loops)
#guard display "Pending" [] == "Pending"
#guard display "Confirmed" ["()"] == "Confirmed(())"
#guard display "Transfer" ["1","9"] == "Transfer(1, 9)"
#guard display "Pair" ["a, b","c"] == display "Pair" ["a","b, c"]
end Nominal
