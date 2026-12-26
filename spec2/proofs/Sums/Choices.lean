import Sums.Schema
namespace Ordered
-- C is the finite set of cases. Each case can have its own arity and
-- heterogeneous family of types. This also covers unnamed slots.
variable {C X : Type} {n : C → Nat} {T : (c : C) → Fin (n c) → Type}
abbrev Payload (n : C → Nat) (T : (c : C) → Fin (n c) → Type) (c : C) :=
  (i : Fin (n c)) → T c i
abbrev Variant (n : C → Nat) (T : (c : C) → Fin (n c) → Type) :=
  Sigma (Payload n T)

def inject (c : C) (args : Payload n T c) : Variant n T := ⟨c,args⟩
def run (fs : (c : C) → Payload n T c → X) (x : Variant n T) :=
  Sums.casesAll fs x

theorem selectCase (fs : (c : C) → Payload n T c → X) (c : C) (args : Payload n T c) :
    run fs (inject c args) = fs c args := rfl
theorem uniqueMatch (fs : (c : C) → Payload n T c → X) (g : Variant n T → X) :
    g = run fs ↔ ∀ c args, g (inject c args) = fs c args :=
  Sums.sum fs g
theorem rebuild (x : Variant n T) : run (fun c p => inject c p) x = x := rfl
theorem differentTag (c d : C) (h : c ≠ d) (x : Payload n T c) (y : Payload n T d) :
    inject c x ≠ inject d y := fun e => h (congrArg Sigma.fst e)

-- A one-case sum of products and a record have equivalent data.
-- All routes are internal, with the complete schema available.
variable {L : Type} {m : Nat} {P : L → Type}
abbrev Single (d : Order L m) (P : L → Type) :=
  Variant (fun _ : Unit => m) (fun _ i => P (d.label i))
def wrap (d : Order L m) (x : Fields P) : Single d P := ⟨(),pack d x⟩
def project (d : Order L m) (x : Single d P) : Fields P := unpack d x.2
theorem readRecord (d : Order L m) (x : Fields P) : project d (wrap d x) = x :=
  byName d x
theorem rebuildRecord (d : Order L m) (x : Single d P) : wrap d (project d x) = x := by
  rcases x with ⟨⟨⟩,p⟩
  simp [project,wrap,bySlot]

-- Structural duality. A subset of labels gives a projection from the
-- larger record and an injection into the larger sum.
variable {A B D : Type} {R : D → Type}
def restrict (i : A → D) (x : Fields R) : Fields (fun a => R (i a)) := fun a => x (i a)
def includeCase (i : A → D) (x : Sigma (fun a => R (i a))) : Sigma R :=
  ⟨i x.1,x.2⟩
theorem restrictTwice (i : A → B) (j : B → D) (x : Fields R) :
    restrict i (restrict j x) = restrict (j ∘ i) x := rfl
theorem includeTwice (i : A → B) (j : B → D) (x : Sigma (fun a => R (j (i a)))) :
    includeCase j (includeCase i x) = (includeCase (R:=R) (j ∘ i) x) := rfl

-- Extend a handler for the rest by handling one whole tag.
def handle [DecidableEq D] (k : D) (here : R k → X)
    (otherwise : Sums.Rest R k → X) (v : Sigma R) : X :=
  Sum.elim here otherwise (Sums.split k v)
theorem selected [DecidableEq D] (k : D) (here : R k → X)
    (otherwise : Sums.Rest R k → X) (x : R k) :
    handle k here otherwise ⟨k,x⟩ = here x := by
  have q := Sums.splitJoin (P := R) k (.inl x)
  unfold handle; rw [show Sums.split k (⟨k,x⟩ : Sigma R) = .inl x from q]; rfl
theorem forwarded [DecidableEq D] (k : D) (here : R k → X)
    (otherwise : Sums.Rest R k → X) (x : Sums.Rest R k) :
    handle k here otherwise (Sums.join k (.inr x)) = otherwise x := by
  unfold handle; rw [Sums.splitJoin]; rfl

-- A guard can fail on that very tag. Forwarding to a remainder that
-- already excludes it cannot preserve the original value.
theorem cannotDrop (k : D) (x : R k) :
    ¬ ∃ y : Sums.Rest R k, Sums.join k (.inr y) = ⟨k,x⟩ := by
  rintro ⟨⟨⟨l,h⟩,v⟩,eq⟩
  exact h (congrArg Sigma.fst eq)

-- Zero slots give exactly one payload. Distinct empty cases remain
-- distinguishable by their tags.
theorem emptyPayload (F : Fin 0 → Type) :
    ∃ x : (i : Fin 0) → F i, ∀ y, y = x :=
  ⟨fun i => Fin.elim0 i,fun _ => funext fun i => Fin.elim0 i⟩
end Ordered
