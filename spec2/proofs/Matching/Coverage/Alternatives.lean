import Matching.Coverage.Matrix
namespace Check

-- Mark one written alternative. A normal result records whether the chosen
-- successful route went through that source occurrence. No Cartesian rows.
inductive Pat where
  | wild
  | left (p : Pat)
  | right (p : Pat)
  | pair (p q : Pat)
  | alt (p q : Pat)
  | mark (p : Pat)

def pick : Pat → Trace → Option Bool
  | .wild, _ => some false
  | .left p, .left x | .right p, .right x => pick p x
  | .pair p q, .pair x y => do
      let a ← pick p x
      let b ← pick q y
      pure (a || b)
  | .alt p q, x =>
      match pick p x with
      | none => pick q x
      | some used => some used
  | .mark p, x => (pick p x).map (fun _ => true)
  | _, _ => none

def matchesShape : Pat → Trace → Bool
  | .wild, _ => true
  | .left p, .left x | .right p, .right x => matchesShape p x
  | .pair p q, .pair x y => matchesShape p x && matchesShape q y
  | .alt p q, x => matchesShape p x || matchesShape q x
  | .mark p, x => matchesShape p x
  | _, _ => false

theorem erase_marks (p : Pat) (z : Trace) :
    (pick p z).isSome = matchesShape p z := by
  induction p generalizing z with
  | wild => rfl
  | left _ ih | right _ ih => cases z <;> simp [pick,matchesShape,ih]
  | pair p q ih ik =>
    cases z with
    | pair x y =>
      simp only [pick,matchesShape,←ih,←ik]
      cases pick p x <;> cases pick q y <;> rfl
    | _ => rfl
  | alt p q ih ik =>
    simp only [pick,matchesShape,←ih,←ik]
    cases pick p z <;> rfl
  | mark p ih => simp [matchesShape,pick,ih]

def usesMark (p : Pat) : Test := fun z => pick p z == some true

theorem source_alternative (f : Form) (above : List Row) (p : Pat) :
    ¬shadowed f above (usesMark p) ↔
    ∃ x : Value structural f, pick p (trace f x) = some true ∧
      covers above (trace f x) = false := by
  simp [shadowed,gap_iff,usesMark]

open Pat
def leaf := Form.leaf (.atom 11)
def bit := Form.choice leaf leaf
def bits := Form.product bit bit
def ff := Pat.pair (.left .wild) (.left .wild)
def row (p : Pat) (g := false) : Row := ⟨matchesShape p,g⟩
def bothBits (i j : Bool) :=
  Pat.alt (if i then .mark (.left .wild) else .left .wild)
    (if j then .mark (.right .wild) else .right .wild)
def unmarked := bothBits false false

-- Four written alternatives contribute. One generated pair does not.
def contributes (p : Pat) := (gap bits structural [row ff] (usesMark p)).isSome
theorem avoid_cross_product_error :
    contributes (.pair (bothBits true false) unmarked) ∧
    contributes (.pair (bothBits false true) unmarked) ∧
    contributes (.pair unmarked (bothBits true false)) ∧
    contributes (.pair unmarked (bothBits false true)) ∧
    gap bits structural [row ff] (matchesShape ff) = none := by decide

-- In Some(True | True), the second True cannot win. The enclosing
-- pattern still covers all the True cases.
def maybeBit := Form.choice leaf bit
def dup := Pat.right (.alt (.right .wild) (.mark (.right .wild)))
theorem nested_duplicate :
    gap maybeBit structural [] (usesMark dup) = none ∧
    (gap maybeBit structural [] (matchesShape dup)).isSome := by decide

-- An earlier, guarded *arm* can decline. Alternatives of one arm are
-- resolved before its guard. A guard does not revive the second True.
theorem after_guard :
    (gap maybeBit structural [row dup true] (matchesShape dup)).isSome ∧
    gap maybeBit structural [row dup] (matchesShape dup) = none := by decide
end Check
