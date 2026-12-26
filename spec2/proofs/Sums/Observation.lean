import Sums.Factor
namespace Dist

-- The trace records events before an outcome. Divergence here has a
-- finite observed prefix. No assumption of successful evaluation.
inductive Result (A : Type)
  | ok (v : A)
  | expected (tag : String)
  | fault (tag : String)
  | diverge
  deriving DecidableEq, Repr
abbrev Run (A : Type) := List String × Result A
variable {I K B A : Type} {R : I → Type}
def after (x : Run A) (f : A → Run B) : Run B :=
  match x.2 with
  | .ok a => ((x.1 ++ (f a).1), (f a).2)
  | .expected e => (x.1,.expected e)
  | .fault e => (x.1,.fault e)
  | .diverge => (x.1,.diverge)
def ret (a : A) : Run A := ([],.ok a)
def mapRun (f : A → B) (v : Run A) : Run B := after v (fun x => ret (f x))
theorem once (v : Run (Choice I K R)) :
    mapRun Prod.fst (mapRun out v) =
      after v (fun ⟨_,k,_⟩ => ret k) := by
  rcases v with ⟨log,v⟩; cases v <;> simp [mapRun,after,ret,out]
theorem trace (v : Run A) (f : A → B) : (mapRun f v).1 = v.1 := by
  rcases v with ⟨log,v⟩; cases v <;> simp [mapRun,after,ret]
theorem preservesRun (v : Run (Choice I K R)) :
    mapRun back (mapRun out v) = v := by
  rcases v with ⟨log,v⟩; cases v <;> simp [mapRun,after,ret,retain]

-- Select the common second slot after evaluating both arguments in
-- their written order, or erroneously move its evaluation to the front.
def written (x : Run A) (y : Run B) := after x (fun _ => y)
def moved (x : Run A) (y : Run B) := after y (fun b => after x (fun _ => ret b))
def failAt (s : String) : Run Nat := ([],.fault s)
theorem changesFault :
    written (failAt "amount") (failAt "invoice") ≠
    moved (failAt "amount") (failAt "invoice") := by decide
theorem changesTermination :
    written (([],.diverge) : Run Nat) (failAt "invoice") ≠
    moved (([],.diverge) : Run Nat) (failAt "invoice") := by decide
#guard written (["amount"],.ok 5) (["invoice"],.ok 9) == (["amount","invoice"],.ok 9)
#guard moved (["amount"],.ok 5) (["invoice"],.ok 9) == (["invoice","amount"],.ok 9)
#guard written (failAt "amount") (ret 9) == ([],.fault "amount")

-- Abstract equality of the entire value is preserved and reflected,
-- while reading the factor alone forgets both the tag and the rest.
theorem complete (x y : Choice I K R) : out x = out y ↔ x = y := by
  constructor
  · intro h; exact congrArg back h
  · intro h; rw [h]
abbrev Example := Choice Bool Nat (fun _ => Nat)
def first : Example := ⟨false,9,1⟩
def second : Example := ⟨true,1,1⟩
theorem notAKey :
    ∃ x y : Example, (out x).1 = (out y).1 ∧ x.1 ≠ y.1 :=
  ⟨first,⟨true,9,1⟩,rfl,by decide⟩
theorem privateDifference :
    ∃ x y : Example, (out x).1 = (out y).1 ∧ x.1 = y.1 ∧ x.2.2 ≠ y.2.2 :=
  ⟨first,⟨false,9,2⟩,rfl,rfl,by decide⟩

def lex (x y : Ordering) := if x == .eq then y else x
def tagFirst (x y : Example) :=
  lex (compare x.1 y.1) (lex (compare x.2.1 y.2.1) (compare x.2.2 y.2.2))
def commonFirst (x y : Example) :=
  lex (compare x.2.1 y.2.1) (lex (compare x.1 y.1) (compare x.2.2 y.2.2))
theorem reversed : tagFirst first second = .lt ∧ commonFirst first second = .gt := by decide

def shortEq (fst snd : Run Bool) := after fst (fun b => if b then snd else ret false)
theorem skipped : let bad : Run Bool := ([],.fault "component")
                  shortEq (ret false) bad = ret false ∧ shortEq bad (ret false) = bad := by
  constructor <;> rfl
end Dist
