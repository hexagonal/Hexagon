import Sums.Duality
namespace Ordered

-- L contains exactly the public labels of one closed declaration.
-- Positions are zero-based in the proofs. Source projections are unchanged.
structure Order (L : Type) (n : Nat) where
  label : Fin n → L
  pos : L → Fin n
  right : ∀ k, label (pos k) = k
  left : ∀ i, pos (label i) = i

variable {L X : Type} {n m r : Nat} {P Q : L → Type}
abbrev Fields (P : L → Type) := (k : L) → P k
abbrev Slots (d : Order L n) (P : L → Type) := (i : Fin n) → P (d.label i)

def pack (d : Order L n) (x : Fields P) : Slots d P := fun i => x (d.label i)
def unpack (d : Order L n) (v : Slots d P) : Fields P :=
  fun k => d.right k ▸ v (d.pos k)

theorem byName (d : Order L n) (x : Fields P) :
    unpack d (pack d x) = x := by
  funext k
  have step (a b : L) (e : a = b) : (e ▸ x a : P b) = x b := by subst b; rfl
  exact step _ _ _

theorem bySlot (d : Order L n) (v : Slots d P) :
    pack d (unpack d v) = v := by
  funext i
  have step (a b : Fin n) (h : a = b) (e : d.label a = d.label b) :
      (e ▸ v a : P (d.label b)) = v b := by subst b; rfl
  exact step _ _ (d.left i) _

theorem extensional (d : Order L n) (x y : Fields P) :
    pack d x = pack d y ↔ ∀ k, x k = y k := by
  constructor
  · intro h
    have eq := congrArg (unpack d) h
    rw [byName,byName] at eq
    rw [eq]; exact fun _ => rfl
  · intro h; rw [funext h]

-- A fieldwise operation commutes with the change in coordinates.
theorem natural (d : Order L n) (f : (k : L) → P k → Q k) (x : Fields P) :
    pack d (fun k => f k (x k)) = (fun i => f (d.label i) (pack d x i)) := rfl

def reindex (d : Order L n) (e : Order L m) (v : Slots d P) : Slots e P :=
  pack e (unpack d v)
theorem sameOrder (d : Order L n) (v : Slots d P) : reindex d d v = v := by
  exact bySlot d v
theorem compose (d : Order L n) (e : Order L m) (f : Order L r) (v : Slots d P) :
    reindex e f (reindex d e v) = reindex d f v := by
  simp [reindex,byName]
theorem uniqueRoute (d : Order L n) (e : Order L m) (v : Slots d P) (w : Slots e P) :
    unpack e w = unpack d v ↔ w = reindex d e v := by
  constructor
  · intro h; unfold reindex; rw [← h,bySlot]
  · rintro rfl; simp [reindex,byName]

-- Supplying every label with its own name as a value distinguishes
-- different orders. No type-dependent permutation guessing is needed.
theorem orderObservable (d e : Order L n) :
    (∀ (A : Type) (x : L → A), (fun i => x (d.label i)) = fun i => x (e.label i)) ↔
      d.label = e.label := by
  constructor
  · intro h; exact h L id
  · intro h A x; rw [h]

-- Universal property, with arbitrary heterogeneous slots.
theorem productLaw (d : Order L n) (fs : (k : L) → X → P k) (h : X → Slots d P) :
    h = (fun x => pack d (Sums.pairAll fs x)) ↔
    ∀ k x, unpack d (h x) k = fs k x := by
  constructor
  · rintro rfl k x; rw [byName]; rfl
  · intro q; funext x
    have eq : unpack d (h x) = Sums.pairAll fs x := funext (fun k => q k x)
    rw [← eq,bySlot]

-- Empty and singleton products, without identifying their source syntax.
theorem emptySlots (d : Order L 0) (x y : Slots d P) : x = y := by
  funext i; exact Fin.elim0 i
theorem singleton (d : Order L 1) (x y : Slots d P) (h : x 0 = y 0) : x = y := by
  funext i
  have q : i = 0 := by omega
  rw [q]; exact h

end Ordered
