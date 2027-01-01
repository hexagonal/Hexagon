/-! Records and tuples with a remainder, which `Subjects.lean` leaves out.
One layer of a product type exposes every part of itself, so `extract` can continue through it. -/
namespace ConstraintStudy
namespace Rows

/-- A structural record type: at most one type per field name. -/
abbrev Row (T : Type) := Nat → Option T

/-- `{fs, ...r}` -/
def fill {T : Type} (fs : List (Nat × T)) (r : Row T) : Row T :=
  fun l => match fs.lookup l with
    | some t => some t
    | none => r l

/-- A written field is read straight from the finished record type. -/
theorem field {T} (fs : List (Nat × T)) (r : Row T) (l : Nat) (t : T)
    (h : fs.lookup l = some t) : fill fs r l = some t := by simp [fill, h]

/-- So is the remainder, because it excludes the written names (`has` lists them). -/
theorem remainder {T} (has : Nat → Bool) (fs gs : List (Nat × T)) (r s : Row T)
    (hf : ∀ l, (fs.lookup l).isSome = has l) (hg : ∀ l, (gs.lookup l).isSome = has l)
    (hr : ∀ l, has l = true → r l = none) (hs : ∀ l, has l = true → s l = none)
    (eq : fill fs r = fill gs s) : r = s := by
  funext l
  have e := congrFun eq l
  cases h : has l with
  | true => rw [hr l h, hs l h]
  | false =>
    have a : fs.lookup l = none := by simpa [h] using hf l
    have b : gs.lookup l = none := by simpa [h] using hg l
    simpa [fill, a, b] using e

/-- Without the exclusion the remainder is lost: `{f: 0, ...r}` hides an `f` in `r`. -/
theorem exclusion_needed : ∃ r s : Row Nat, r ≠ s ∧ fill [(0, 0)] r = fill [(0, 0)] s := by
  refine ⟨fun _ => none, fun l => if l = 0 then some 1 else none, ?_, ?_⟩
  · intro h; have := congrFun h 0; simp at this
  · funext l
    by_cases h : l = 0
    · subst h; rfl
    · have : (l == 0) = false := by simpa using h
      simp [fill, List.lookup, this, h]

/-- `(ps, ...r)`: a written prefix has a fixed length, so both parts are recovered. -/
theorem tuple {T} (ps qs r s : List T) (len : ps.length = qs.length)
    (eq : ps ++ r = qs ++ s) : ps = qs ∧ r = s := List.append_inj eq len

end Rows
end ConstraintStudy
