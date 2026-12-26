import Std
namespace Absence
variable {A B E : Type}

def swap : Option (Option A) → Option (Option A)
  | none => some none
  | some none => none
  | some (some a) => some (some a)

theorem involution (x : Option (Option A)) : swap (swap x) = x := by
  rcases x with _ | (_ | a) <;> rfl

theorem forgetSwap (x : Option (Option A)) : (swap x).join = x.join := by
  rcases x with _ | (_ | a) <;> rfl

-- A consumer can be implemented after flattening precisely in this case.
theorem factor (f : Option (Option A) → B) :
    (∃ g : Option A → B, ∀ x, f x = g x.join) ↔ f none = f (some none) := by
  constructor
  · rintro ⟨g,h⟩
    exact (h none).trans (h (some none)).symm
  · intro eq
    refine ⟨fun y => f (some y), ?_⟩
    rintro (_ | x)
    · exact eq
    · rfl

theorem mapCompatible (f : A → B) (x : Option (Option A)) :
    (x.map (Option.map f)).join = x.join.map f := by cases x <;> rfl

-- Inductive count of all possible absent positions. No assumptions on A.
def nest : Nat → Type → Type
  | 0, A => A
  | n+1, A => Option (nest n A)

def tag : (n : Nat) → nest n A → Sum (Fin n) A
  | 0, a => .inr a
  | _+1, none => .inl 0
  | n+1, some x =>
    match tag n x with
    | .inl i => .inl i.succ
    | .inr a => .inr a

def build : (n : Nat) → Sum (Fin n) A → nest n A
  | 0, .inl i => Fin.elim0 i
  | 0, .inr a => a
  | n+1, .inr a => some (build n (.inr a))
  | n+1, .inl i => Fin.cases none (fun j => some (build n (.inl j))) i

theorem allLayers (n : Nat) (x : nest n A) : build n (tag n x) = x := by
  induction n with
  | zero => rfl
  | succ n ih =>
    change Option (nest n A) at x
    cases x with
    | none => rfl
    | some y =>
      have h := ih y
      rw [tag]
      cases e : tag n y with
      | inl i => rw [e] at h; exact congrArg some h
      | inr a => rw [e] at h; exact congrArg some h

theorem allPositions (n : Nat) (x : Sum (Fin n) A) : tag n (build n x) = x := by
  induction n with
  | zero => cases x with
    | inl i => exact Fin.elim0 i
    | inr => rfl
  | succ n ih =>
    cases x with
    | inr a => simp [build,tag,ih]
    | inl i =>
      refine Fin.cases ?_ (fun j => ?_) i
      · rfl
      · change tag (n+1) (some (build n (.inl j : Sum (Fin n) A))) = _
        rw [tag,ih]

theorem never (x : Option Empty) : x = none := by
  cases x with
  | none => rfl
  | some a => exact nomatch a

theorem noEncoding (f : Option (Option Empty) → Option Empty) :
    f none = f (some none) := (never _).trans (never _).symm
end Absence
