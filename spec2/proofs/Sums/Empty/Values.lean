import Sums.Duality

namespace Zero
variable {A B : Type}

-- Empty index set and singleton index set in the earlier sum model.
theorem noTag (P : Empty → Type) (v : Sigma P) : False := nomatch v.1
theorem uniqueElim (f g : Empty → A) : f = g := by funext e; cases e
theorem singleTag (P : Unit → Type) (v : Sigma P) :
    ∃ x : P (), v = ⟨(), x⟩ ∧ ∀ y : P (), v = ⟨(), y⟩ → y = x := by
  rcases v with ⟨⟨⟩,x⟩
  exact ⟨x,rfl,fun _ h => by simpa using h.symm⟩

-- A case without fields vs one field whose type is Unit.
theorem emptyProduct (P : Empty → Type) :
    ∃ xs : (i : Empty) → P i, ∀ ys, ys = xs := by
  exact ⟨(fun i => nomatch i),fun _ => by funext i; cases i⟩
theorem distinctTags (P : Bool → Type) (x : P true) (y : P false) :
    (⟨true,x⟩ : Sigma P) ≠ ⟨false,y⟩ := by
  intro h; have := congrArg Sigma.fst h; contradiction

def removeFailure : Sum A Empty → A
  | .inl a => a
  | .inr e => nomatch e

theorem successRound (x : A) : removeFailure (.inl x) = x := rfl
theorem outcomeRound (v : Sum A Empty) : Sum.inl (removeFailure v) = v := by
  cases v with
  | inl => rfl
  | inr e => cases e

theorem productZero (v : A × Empty) : False := nomatch v.2
theorem productUnit (v : Unit × A) : ((),v.2) = v := rfl
def optional : Sum Unit A → Option A
  | .inl _ => none
  | .inr a => some a
def tagged : Option A → Sum Unit A
  | none => .inl ()
  | some x => .inr x
theorem optionalRound (x : Option A) : optional (tagged x) = x := by cases x <;> rfl
theorem taggedRound (x : Sum Unit A) : tagged (optional x) = x := by cases x <;> rfl

inductive Wrapper (α : Type)
  | wrap (x : α)
def unwrap : Wrapper A → A | .wrap a => a
theorem rebuild (v : Wrapper A) : Wrapper.wrap (unwrap v) = v := by cases v; rfl
theorem emptyWrapper (v : Wrapper Empty) : False := nomatch unwrap v
theorem singletonWrapper (v : Wrapper Unit) : v = Wrapper.wrap () := by cases v; rfl
theorem manyWrapper : Wrapper.wrap true ≠ Wrapper.wrap false := by simp

-- Exactly one *possible* case need not mean one possible value.
theorem onlyNone (x : Option Empty) : x = none := by cases x <;> first | rfl | contradiction
theorem onlyNil (xs : List Empty) : xs = [] := by cases xs <;> first | rfl | contradiction
theorem onlyTag (P : Bool → Type) (dead : P false → False) (v : Sigma P) :
    ∃ x, v = ⟨true,x⟩ := by
  rcases v with ⟨_|_,v⟩
  · exact False.elim (dead v)
  · exact ⟨v,rfl⟩

-- Elm's strict finite recursive encoding has no finite constructor tree.
inductive Again where | more : Again → Again
theorem noFiniteAgain (x : Again) : False := by induction x with | more _ ih => exact ih

-- The checking rule for a sole case must inspect nested patterns too.
def matchesTrue : Wrapper Bool → Bool | .wrap x => x
theorem refutableInside : ∃ v, matchesTrue v = false := ⟨.wrap false,rfl⟩

-- The same argument can't remove a guard on the one surviving tag.
theorem guardMisses (g : A → Bool) (x : A) (h : g x = false) :
    ∃ v : Sum A Empty, g (removeFailure v) = false := ⟨.inl x,h⟩
end Zero
