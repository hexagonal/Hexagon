import Sums.Schema
namespace Dist
open Ordered

variable {I K : Type} {R : I → Type}
abbrev Choice (I : Type) (K : Type) (R : I → Type) := Σ i, K × R i
def out (v : Choice I K R) : K × Sigma R := (v.2.1, ⟨v.1,v.2.2⟩)
def back (v : K × Sigma R) : Choice I K R := ⟨v.2.1,v.1,v.2.2⟩

theorem retain (v : Choice I K R) : back (out v) = v := rfl
theorem rebuild (v : K × Sigma R) : out (back v) = v := rfl
theorem uniqueRead (f : Choice I K R → K) :
    f = (fun x => (out x).1) ↔ ∀ i k r, f ⟨i,k,r⟩ = k := by
  constructor
  · rintro rfl; intros; rfl
  · intro h; funext v; exact h v.1 v.2.1 v.2.2

def put (v : Choice I K R) (k : K) := back (k,(out v).2)
theorem untouched (v : Choice I K R) (k : K) : (out (put v k)).2 = (out v).2 := rfl
theorem readWrite (v : Choice I K R) (k : K) : (out (put v k)).1 = k := rfl
theorem writeRead (v : Choice I K R) : put v (out v).1 = v := rfl
theorem lastWrite (v : Choice I K R) (k l : K) : put (put v k) l = put v l := rfl

-- A case labels every slot exactly once. Partition its labels into
-- distinguished labels L and the remaining labels D, with arbitrary types.
variable {L D : Type} {A : L → Type} {B : D → Type} {n : Nat}
abbrev Payload (A : L → Type) (B : D → Type) := Sum.elim A B
def splitSlots (d : Order (L ⊕ D) n) (x : Slots d (Payload A B)) :
    Fields A × Fields B :=
  (fun k => unpack d x (.inl k), fun k => unpack d x (.inr k))
def mergeSlots (d : Order (L ⊕ D) n) (x : Fields A × Fields B) :
    Slots d (Payload A B) :=
  pack d (fun label => match label with
    | .inl k => x.1 k
    | .inr k => x.2 k)

theorem indexed (d : Order (L ⊕ D) n) (x : Slots d (Payload A B)) (k : L) :
    (splitSlots d x).1 k = (d.right (.inl k) ▸ x (d.pos (.inl k)) : Payload A B (.inl k)) := rfl
theorem unpackMerge (d : Order (L ⊕ D) n) (x : Fields A × Fields B) :
    splitSlots d (mergeSlots d x) = x := by
  simp only [splitSlots,mergeSlots,byName]
theorem mergeSplit (d : Order (L ⊕ D) n) (x : Slots d (Payload A B)) :
    mergeSlots d (splitSlots d x) = x := by
  unfold mergeSlots splitSlots
  refine Eq.trans ?_ (bySlot d x)
  apply congrArg (pack d)
  funext k; cases k <;> rfl

-- Different cases can have different arities, residual fields and orders.
variable {E : I → Type} {m : I → Nat} (ds : (i : I) → Order (L ⊕ E i) (m i))
abbrev Raw (A : L → Type) (F : (i : I) → E i → Type) :=
  Σ i, Slots (ds i) (Payload A (F i))
variable {F : (i : I) → E i → Type}
def distribute (v : Raw ds A F) : Fields A × (Σ i, Fields (F i)) :=
  out (R := fun i => Fields (F i)) ⟨v.1,splitSlots (ds v.1) v.2⟩
def collect (p : Fields A × (Σ i, Fields (F i))) : Raw ds A F :=
  ⟨p.2.1,mergeSlots (ds p.2.1) (p.1,p.2.2)⟩
theorem rawRoundTrip (v : Raw ds A F) : collect ds (distribute ds v) = v := by
  rcases v with ⟨i,v⟩
  simp [collect,distribute,out]
  exact mergeSplit (ds i) v
theorem factoredRoundTrip (p : Fields A × (Σ i, Fields (F i))) :
    distribute ds (collect ds p) = p := by
  rcases p with ⟨a,i,b⟩
  simp [collect,distribute,out,unpackMerge]
end Dist
